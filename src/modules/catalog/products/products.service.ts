import { Injectable } from '@nestjs/common';
import { uniqueViolation } from '../../../shared/database/prisma-errors';
import {
  ConflictError,
  DomainError,
  NotFoundError,
} from '../../../shared/errors/application-errors';
import { slugify } from '../slug';
import {
  PRODUCT_STATUSES,
  assertCanArchiveVariant,
  assertSelectionCoversOptions,
  assertValidOptions,
  assertValidVariants,
  canonicalSelection,
  nextProductStatus,
  type ProductStatus,
  type ProductTransition,
} from './catalog-rules';
import type {
  AddVariantDto,
  CreateProductDto,
  UpdateProductDto,
  UpdateVariantDto,
} from './dto/product.dto';
import { imageKey } from '../images/image-rules';
import { ImageStorage } from '../images/image-storage';
import { StockLevels } from '../../inventory/application/stock-levels';
import { ProductsRepository } from './products.repository';
import type { ProductRecord, VariantSnapshot } from './products.types';
import { toAdminView, toImageView, toPublicView, type ImageUrl } from './products.views';

/** Constraints únicas do catálogo (ver a migração) e a mensagem de cada uma. */
const CONFLICT_MESSAGES: Record<string, string> = {
  product_variants_sku_key: 'Já existe uma variante com esse SKU',
  products_slug_key: 'Já existe um produto com esse slug',
  product_variants_product_id_options_key_key:
    'Já existe uma variante com essa combinação de opções',
};

@Injectable()
export class ProductsService {
  constructor(
    private readonly products: ProductsRepository,
    private readonly stock: StockLevels,
    private readonly storage: ImageStorage,
  ) {}

  private readonly imageUrl: ImageUrl = (productId, imageId) =>
    this.storage.urlOf(imageKey(productId, imageId));

  // ---- vitrine -------------------------------------------------------------------------------

  /** `inStock`: alguma variante ativa tem unidade disponível (sem dizer quantas). */
  async listForStorefront(query: { category?: string; cursor?: string; limit: number }) {
    const { items, nextCursor } = await this.products.list({
      statuses: ['ACTIVE'],
      requireActiveVariant: true,
      categorySlug: query.category,
      cursor: query.cursor,
      limit: query.limit,
    });
    const stock = await this.stock.statusOf(items.flatMap((item) => item.activeVariantIds));
    return {
      items: items.map(({ id, name, slug, category, priceFromCents, cover, activeVariantIds }) => ({
        id,
        name,
        slug,
        category,
        priceFromCents,
        cover: cover && toImageView(id, cover, this.imageUrl),
        inStock: activeVariantIds.some((v) => (stock.get(v) ?? 'OUT_OF_STOCK') !== 'OUT_OF_STOCK'),
      })),
      nextCursor,
    };
  }

  async getForStorefront(slug: string) {
    const product = await this.products.findActiveBySlug(slug);
    if (!product || !product.variants.some((v) => v.status === 'ACTIVE')) {
      throw new NotFoundError('Produto não encontrado');
    }
    const stock = await this.stock.statusOf(product.variants.map((v) => v.id));
    return toPublicView(product, stock, this.imageUrl);
  }

  // ---- outros módulos ------------------------------------------------------------------------

  /** Variantes pelo id, para o carrinho e os pedidos. Id que não existe fica fora do mapa. */
  async getVariantSnapshots(ids: string[]): Promise<Map<string, VariantSnapshot>> {
    const snapshots = await this.products.findVariantSnapshots([...new Set(ids)]);
    return new Map(snapshots.map((s) => [s.variantId, s]));
  }

  // ---- gestão --------------------------------------------------------------------------------

  async listForAdmin(query: {
    category?: string;
    status?: ProductStatus;
    cursor?: string;
    limit: number;
  }) {
    const { items, nextCursor } = await this.products.list({
      statuses: query.status ? [query.status] : [...PRODUCT_STATUSES],
      requireActiveVariant: false,
      categorySlug: query.category,
      cursor: query.cursor,
      limit: query.limit,
    });
    return {
      items: items.map(({ id, name, slug, status, category, priceFromCents, cover }) => ({
        id,
        name,
        slug,
        status,
        category,
        priceFromCents,
        cover: cover && toImageView(id, cover, this.imageUrl),
      })),
      nextCursor,
    };
  }

  async getForAdmin(id: string) {
    return toAdminView(await this.mustFind(id), this.imageUrl);
  }

  /** Cria como rascunho: só aparece na vitrine depois de publicado. */
  async create(dto: CreateProductDto) {
    assertValidOptions(dto.options);
    const input = {
      ...dto,
      variants: dto.variants.map((v) => ({
        ...v,
        options: canonicalSelection(dto.options, v.options),
      })),
    };
    assertValidVariants(input.options, input.variants);
    if (!(await this.products.categoryExists(input.categoryId))) {
      throw new DomainError('A categoria não existe');
    }
    const slug = input.slug ?? slugify(input.name);
    if (!slug) throw new DomainError('Não foi possível gerar um slug a partir do nome; informe um');

    const id = await this.translateConflicts(() =>
      this.products.inTransaction((tx) => tx.create({ ...input, slug })),
    );
    return this.getForAdmin(id);
  }

  async update(id: string, input: UpdateProductDto) {
    await this.mustFind(id);
    if (input.categoryId && !(await this.products.categoryExists(input.categoryId))) {
      throw new DomainError('A categoria não existe');
    }
    await this.translateConflicts(() => this.products.update(id, input));
    return this.getForAdmin(id);
  }

  async transition(id: string, transition: ProductTransition) {
    await this.products.inTransaction(async (tx) => {
      const product = await tx.lockProduct(id);
      if (!product) throw new NotFoundError('Produto não encontrado');
      const next = nextProductStatus(product.status, transition, await tx.countActiveVariants(id));
      await tx.setStatus(id, next);
    });
    return this.getForAdmin(id);
  }

  async addVariant(productId: string, input: AddVariantDto) {
    await this.translateConflicts(() =>
      this.products.inTransaction(async (tx) => {
        const locked = await tx.lockProduct(productId);
        if (!locked) throw new NotFoundError('Produto não encontrado');
        if (locked.status === 'ARCHIVED') {
          throw new DomainError('Restaure o produto antes de adicionar variantes');
        }
        const product = { id: productId, options: await tx.findOptions(productId) };
        const variant = {
          ...input,
          options: canonicalSelection(
            product.options.map((o) => ({ name: o.name, values: o.values.map((v) => v.value) })),
            input.options,
          ),
        };
        assertSelectionCoversOptions(
          product.options.map((o) => o.name),
          variant,
        );
        await tx.addVariant(product, variant);
      }),
    );
    return this.getForAdmin(productId);
  }

  async updateVariant(variantId: string, input: UpdateVariantDto) {
    const variant = await this.mustFindVariant(variantId);
    await this.products.updateVariantPrice(variantId, input.priceCents);
    return this.getForAdmin(variant.productId);
  }

  async archiveVariant(variantId: string) {
    const productId = await this.products.inTransaction(async (tx) => {
      const found = await tx.findVariant(variantId);
      if (!found) throw new NotFoundError('Variante não encontrada');
      // A FK da variante é Restrict e produtos não se apagam: a linha sempre existe.
      const product = (await tx.lockProduct(found.productId))!;
      // Relida depois da trava: outra requisição pode ter arquivado a mesma variante.
      const variant = (await tx.findVariant(variantId))!;
      assertCanArchiveVariant(
        product.status,
        variant.status,
        await tx.countActiveVariants(product.id),
      );
      await tx.setVariantStatus(variantId, 'ARCHIVED');
      return product.id;
    });
    return this.getForAdmin(productId);
  }

  async restoreVariant(variantId: string) {
    const variant = await this.mustFindVariant(variantId);
    if (variant.status === 'ACTIVE') throw new DomainError('A variante já está ativa');
    await this.products.setVariantStatus(variantId, 'ACTIVE');
    return this.getForAdmin(variant.productId);
  }

  // ---- apoio ---------------------------------------------------------------------------------

  private async mustFind(id: string): Promise<ProductRecord> {
    const product = await this.products.findById(id);
    if (!product) throw new NotFoundError('Produto não encontrado');
    return product;
  }

  private async mustFindVariant(id: string) {
    const variant = await this.products.findVariant(id);
    if (!variant) throw new NotFoundError('Variante não encontrada');
    return variant;
  }

  /** Converte a violação de unicidade do banco (corrida entre duas gravações) em 409. */
  private async translateConflicts<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      const constraint = uniqueViolation(error);
      if (constraint === null) throw error;
      const message = CONFLICT_MESSAGES[constraint];
      if (message) throw new ConflictError(message);
      throw new ConflictError('O registro conflita com um que já existe');
    }
  }
}
