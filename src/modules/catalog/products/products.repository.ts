import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../../shared/database/prisma.service';
import { Money } from '../../../shared/money/money';
import {
  combinationKey,
  type OptionInput,
  type ProductStatus,
  type VariantInput,
  type VariantStatus,
} from './catalog-rules';
import type {
  ImageRecord,
  OptionRecord,
  Page,
  ProductRecord,
  ProductSummaryWithVariants,
  VariantSnapshot,
} from './products.types';

type Db = PrismaService | Prisma.TransactionClient;

const imageSelect = {
  id: true,
  alt: true,
  width: true,
  height: true,
  optionValue: { select: { value: true, option: { select: { name: true } } } },
} satisfies Prisma.ProductImageSelect;

const imageOrder = [
  { position: 'asc' },
  { id: 'asc' },
] satisfies Prisma.ProductImageOrderByWithRelationInput[];

const detailInclude = {
  images: { orderBy: imageOrder, select: imageSelect },
  category: { select: { id: true, name: true, slug: true } },
  options: {
    orderBy: { position: 'asc' },
    include: { values: { orderBy: { position: 'asc' } } },
  },
  variants: {
    orderBy: { id: 'asc' },
    include: { optionValues: { include: { optionValue: { include: { option: true } } } } },
  },
} satisfies Prisma.ProductInclude;

type ImageRow = Prisma.ProductImageGetPayload<{ select: typeof imageSelect }>;
type ProductRow = Prisma.ProductGetPayload<{ include: typeof detailInclude }>;

export interface ListFilter {
  statuses: ProductStatus[];
  categorySlug?: string;
  /** Só produtos com alguma variante ativa (a vitrine). */
  requireActiveVariant: boolean;
  cursor?: string;
  limit: number;
}

/** Consultas do catálogo. Funciona com o cliente normal ou dentro de uma transação. */
export class ProductsQueries {
  constructor(protected readonly db: Db) {}

  async findById(id: string): Promise<ProductRecord | null> {
    const row = await this.db.product.findUnique({ where: { id }, include: detailInclude });
    return row && toRecord(row);
  }

  async findActiveBySlug(slug: string): Promise<ProductRecord | null> {
    const row = await this.db.product.findFirst({
      where: { slug, status: 'ACTIVE' },
      include: detailInclude,
    });
    return row && toRecord(row);
  }

  /** Paginação por cursor sobre o id (UUID v7, ordenado pelo tempo): mais novos primeiro. */
  async list(filter: ListFilter): Promise<Page<ProductSummaryWithVariants>> {
    const rows = await this.db.product.findMany({
      where: {
        status: { in: filter.statuses },
        ...(filter.requireActiveVariant && { variants: { some: { status: 'ACTIVE' } } }),
        // A categoria-pai também lista os produtos das suas subcategorias.
        ...(filter.categorySlug && {
          OR: [
            { category: { slug: filter.categorySlug } },
            { category: { parent: { slug: filter.categorySlug } } },
          ],
        }),
        ...(filter.cursor && { id: { lt: filter.cursor } }),
      },
      orderBy: { id: 'desc' },
      take: filter.limit + 1,
      select: {
        id: true,
        name: true,
        slug: true,
        status: true,
        category: { select: { name: true, slug: true } },
        variants: { where: { status: 'ACTIVE' }, select: { id: true, priceCents: true } },
        // Sem a foto de uma cor que saiu de linha: a capa mostra algo que dá para comprar.
        images: {
          where: {
            OR: [
              { optionValueId: null },
              { optionValue: { variants: { some: { variant: { status: 'ACTIVE' } } } } },
            ],
          },
          orderBy: imageOrder,
          take: 1,
          select: imageSelect,
        },
      },
    });

    const page = rows.slice(0, filter.limit);
    return {
      items: page.map(({ variants, images, ...product }) => ({
        ...product,
        cover: images.length ? toImage(images[0]) : null,
        priceFromCents:
          Money.min(variants.map((v) => Money.fromCents(v.priceCents)))?.cents ?? null,
        activeVariantIds: variants.map((v) => v.id),
      })),
      nextCursor: rows.length > filter.limit ? page[page.length - 1].id : null,
    };
  }

  /** Variantes pelo id, com o produto. Ids que não existem ficam de fora. */
  async findVariantSnapshots(ids: string[]): Promise<VariantSnapshot[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.productVariant.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        sku: true,
        priceCents: true,
        status: true,
        product: { select: { name: true, slug: true, status: true } },
        optionValues: {
          select: { optionValue: { select: { value: true, option: { select: { name: true } } } } },
        },
      },
    });
    return rows.map((row) => ({
      variantId: row.id,
      sku: row.sku,
      priceCents: row.priceCents,
      productName: row.product.name,
      productSlug: row.product.slug,
      selection: Object.fromEntries(
        row.optionValues.map(({ optionValue }) => [optionValue.option.name, optionValue.value]),
      ),
      purchasable: row.status === 'ACTIVE' && row.product.status === 'ACTIVE',
    }));
  }

  async categoryExists(id: string): Promise<boolean> {
    return (await this.db.category.count({ where: { id } })) > 0;
  }

  /** Cria produto, opções, valores e variantes. Chamar dentro de uma transação. */
  async create(input: {
    name: string;
    slug: string;
    description: string;
    categoryId: string;
    options: OptionInput[];
    variants: VariantInput[];
  }): Promise<string> {
    const product = await this.db.product.create({
      data: {
        name: input.name,
        slug: input.slug,
        description: input.description,
        categoryId: input.categoryId,
        options: {
          create: input.options.map((option, i) => ({
            name: option.name,
            position: i,
            values: { create: option.values.map((value, j) => ({ value, position: j })) },
          })),
        },
      },
      select: {
        id: true,
        options: {
          select: { id: true, name: true, values: { select: { id: true, value: true } } },
        },
      },
    });

    for (const variant of input.variants) {
      await this.insertVariant(product.id, product.options, variant);
    }
    return product.id;
  }

  async update(
    id: string,
    data: { name?: string; slug?: string; description?: string; categoryId?: string },
  ): Promise<void> {
    await this.db.product.update({ where: { id }, data });
  }

  /**
   * Trava a linha do produto até o fim da transação (SELECT ... FOR UPDATE). Duas operações
   * concorrentes sobre o mesmo produto (publicar, arquivar variantes) passam a rodar em fila,
   * e a contagem de variantes ativas que cada uma lê continua valendo quando ela grava.
   */
  async lockProduct(id: string): Promise<{ id: string; status: ProductStatus } | null> {
    const rows = await this.db.$queryRaw<{ id: string; status: ProductStatus }[]>`
      SELECT id, status::text AS status FROM products WHERE id = ${id}::uuid FOR UPDATE`;
    return rows[0] ?? null;
  }

  async setStatus(id: string, status: ProductStatus): Promise<void> {
    await this.db.product.update({ where: { id }, data: { status } });
  }

  countActiveVariants(productId: string): Promise<number> {
    return this.db.productVariant.count({ where: { productId, status: 'ACTIVE' } });
  }

  findVariant(
    id: string,
  ): Promise<{ id: string; productId: string; status: VariantStatus } | null> {
    return this.db.productVariant.findUnique({
      where: { id },
      select: { id: true, productId: true, status: true },
    });
  }

  /**
   * Opções do produto com os valores, na ordem de exibição. Dentro de uma transação, use esta
   * leitura e não o findById: o Prisma 7 dispara em paralelo as relações irmãs de um include
   * (categoria, opções, variantes) na mesma conexão, e o pg avisa que isso deixa de funcionar
   * no pg 9. Aqui cada nível tem uma relação só.
   */
  findOptions(productId: string): Promise<OptionRecord[]> {
    return this.db.productOption.findMany({
      where: { productId },
      orderBy: { position: 'asc' },
      select: {
        id: true,
        name: true,
        values: { orderBy: { position: 'asc' }, select: { id: true, value: true } },
      },
    });
  }

  /** Nova variante de um produto existente; valores novos de opções existentes são criados. */
  async addVariant(
    product: { id: string; options: OptionRecord[] },
    variant: VariantInput,
  ): Promise<void> {
    const options = [];
    for (const option of product.options) {
      const chosen = variant.options[option.name];
      if (option.values.some((v) => v.value === chosen)) {
        options.push(option);
        continue;
      }
      const created = await this.db.optionValue.create({
        data: { optionId: option.id, value: chosen, position: option.values.length },
        select: { id: true, value: true },
      });
      options.push({ ...option, values: [...option.values, created] });
    }
    await this.insertVariant(product.id, options, variant);
  }

  async updateVariantPrice(id: string, priceCents: number): Promise<void> {
    await this.db.productVariant.update({ where: { id }, data: { priceCents } });
  }

  async setVariantStatus(id: string, status: VariantStatus): Promise<void> {
    await this.db.productVariant.update({ where: { id }, data: { status } });
  }

  // ---- fotos ---------------------------------------------------------------------------------

  findStatus(id: string): Promise<{ status: ProductStatus } | null> {
    return this.db.product.findUnique({ where: { id }, select: { status: true } });
  }

  countImages(productId: string): Promise<number> {
    return this.db.productImage.count({ where: { productId } });
  }

  findImage(id: string): Promise<{ productId: string } | null> {
    return this.db.productImage.findUnique({ where: { id }, select: { productId: true } });
  }

  async listImageIds(productId: string): Promise<string[]> {
    const rows = await this.db.productImage.findMany({
      where: { productId },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /** Entra no fim da fila. Chamar com o produto travado, ou duas fotos pegam a mesma posição. */
  async addImage(image: {
    id: string;
    productId: string;
    optionValueId: string | null;
    alt: string;
    width: number;
    height: number;
  }): Promise<void> {
    const { _max } = await this.db.productImage.aggregate({
      where: { productId: image.productId },
      _max: { position: true },
    });
    await this.db.productImage.create({
      data: { ...image, position: (_max.position ?? -1) + 1 },
    });
  }

  /** false: a foto não existe mais. */
  async updateImage(
    id: string,
    data: { alt?: string; optionValueId?: string | null },
  ): Promise<boolean> {
    return (await this.db.productImage.updateMany({ where: { id }, data })).count > 0;
  }

  /** Grava as posições de uma vez, na ordem da lista. */
  async setImageOrder(productId: string, imageIds: string[]): Promise<void> {
    await this.db.$executeRaw`
      UPDATE product_images AS image SET position = wanted.place - 1
      FROM unnest(${imageIds}::uuid[]) WITH ORDINALITY AS wanted(id, place)
      WHERE image.id = wanted.id AND image.product_id = ${productId}::uuid`;
  }

  /** false: outra requisição já apagou. */
  async deleteImage(id: string): Promise<boolean> {
    return (await this.db.productImage.deleteMany({ where: { id } })).count > 0;
  }

  private async insertVariant(
    productId: string,
    options: Pick<OptionRecord, 'name' | 'values'>[],
    variant: VariantInput,
  ): Promise<void> {
    const valueIds = options.map((option) => {
      const value = option.values.find((v) => v.value === variant.options[option.name]);
      if (!value)
        throw new Error(`Valor ${variant.options[option.name]} não encontrado em ${option.name}`);
      return value.id;
    });

    await this.db.productVariant.create({
      data: {
        productId,
        sku: variant.sku,
        priceCents: variant.priceCents,
        optionsKey: combinationKey(variant.options),
        optionValues: { create: valueIds.map((optionValueId) => ({ optionValueId })) },
      },
    });
  }
}

@Injectable()
export class ProductsRepository extends ProductsQueries {
  constructor(private readonly prisma: PrismaService) {
    super(prisma);
  }

  /** Roda `work` numa transação: ou tudo é gravado, ou nada. */
  inTransaction<T>(work: (queries: ProductsQueries) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((tx) => work(new ProductsQueries(tx)));
  }
}

function toImage({ optionValue, ...image }: ImageRow): ImageRecord {
  return {
    ...image,
    option: optionValue && { name: optionValue.option.name, value: optionValue.value },
  };
}

function toRecord(row: ProductRow): ProductRecord {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    status: row.status,
    category: row.category,
    options: row.options.map((o) => ({
      id: o.id,
      name: o.name,
      values: o.values.map((v) => ({ id: v.id, value: v.value })),
    })),
    variants: row.variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      priceCents: v.priceCents,
      status: v.status,
      selection: Object.fromEntries(
        v.optionValues.map(({ optionValue }) => [optionValue.option.name, optionValue.value]),
      ),
    })),
    images: row.images.map(toImage),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
