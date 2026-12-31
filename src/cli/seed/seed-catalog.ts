import type { INestApplicationContext } from '@nestjs/common';
import { AuthService } from '../../modules/auth/auth.service';
import { CategoriesService } from '../../modules/catalog/categories/categories.service';
import { CreateProductSchema } from '../../modules/catalog/products/dto/product.dto';
import { ProductsService } from '../../modules/catalog/products/products.service';
import { StockLevels } from '../../modules/inventory/application/stock-levels';
import { SEED_CATEGORIES, SEED_PRODUCTS, type SeedProduct } from './catalog-data';

type AdminProduct = Awaited<ReturnType<ProductsService['getForAdmin']>>;

/** Slugs dos produtos que esta execução publicou e dos que ficaram como estavam. */
export interface SeedReport {
  published: string[];
  skipped: string[];
}

const STOCK_REASON = 'Estoque inicial de exemplo';

/**
 * Põe na loja as categorias e os produtos de exemplo, pelos mesmos casos de uso das rotas de
 * gestão: valem as regras do catálogo, e a entrada de estoque fica no histórico.
 *
 * Pode rodar de novo: nada é duplicado, e produto publicado ou arquivado fica como está. Publicar é
 * o último passo de cada produto; se a execução parar no meio, sobra um rascunho, e a próxima o
 * completa. Por isso, um produto de exemplo que o admin despublicou volta a ser publicado.
 */
export async function seedCatalog(app: INestApplicationContext): Promise<SeedReport> {
  const actorId = await app.get(AuthService).findActiveAdminId();
  if (!actorId) throw new Error('Crie um admin antes: npm run admin:create');

  const products = app.get(ProductsService);
  const categoryIds = await seedCategories(app.get(CategoriesService));
  const existing = await productIdsBySlug(products);

  const report: SeedReport = { published: [], skipped: [] };
  for (const seed of SEED_PRODUCTS) {
    try {
      const id = existing.get(seed.slug);
      const product = id
        ? await products.getForAdmin(id)
        : await products.create(
            CreateProductSchema.parse({ ...seed, categoryId: categoryIds.get(seed.category) }),
          );
      if (!isUnfinished(product, seed)) {
        report.skipped.push(seed.slug);
        continue;
      }
      await receiveStock(app.get(StockLevels), product, seed, actorId);
      await products.transition(product.id, 'publish');
      report.published.push(seed.slug);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`${seed.slug}: ${reason}`, { cause: error });
    }
  }
  return report;
}

/**
 * Rascunho só com variantes ativas do exemplo. Fica de fora o produto de outra pessoa com o mesmo
 * slug e o que o admin já mexeu, arquivando uma variante.
 */
function isUnfinished(product: AdminProduct, seed: SeedProduct): boolean {
  const skus = new Set(seed.variants.map((v) => v.sku));
  return (
    product.status === 'DRAFT' &&
    product.variants.every((v) => v.status === 'ACTIVE' && skus.has(v.sku))
  );
}

/** Só dá entrada na variante sem nenhum movimento: completar um rascunho não soma duas vezes. */
async function receiveStock(
  levels: StockLevels,
  product: AdminProduct,
  seed: SeedProduct,
  actorId: string,
): Promise<void> {
  const quantities = new Map(seed.variants.map((v) => [v.sku, v.stock]));
  for (const { id: variantId, sku } of product.variants) {
    const quantity = quantities.get(sku) ?? 0;
    if (quantity === 0 || (await levels.get(variantId)).movements.length > 0) continue;
    await levels.record({ variantId, type: 'RECEIPT', quantity, reason: STOCK_REASON, actorId });
  }
}

/** Cria as categorias que faltam e devolve o id de cada uma pelo slug. */
async function seedCategories(categories: CategoriesService): Promise<Map<string, string>> {
  const tree = await categories.tree();
  const ids = new Map(tree.flatMap((root) => [root, ...root.children]).map((c) => [c.slug, c.id]));
  for (const { slug, name, parent } of SEED_CATEGORIES) {
    if (ids.has(slug)) continue;
    const parentId = parent && ids.get(parent);
    ids.set(slug, (await categories.create({ slug, name, parentId })).id);
  }
  return ids;
}

async function productIdsBySlug(products: ProductsService): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  let cursor: string | undefined;
  do {
    const page = await products.listForAdmin({ cursor, limit: 50 });
    for (const { slug, id } of page.items) ids.set(slug, id);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return ids;
}
