import request from 'supertest';
import { SEED_PRODUCTS } from '../src/cli/seed/catalog-data';
import { seedCatalog } from '../src/cli/seed/seed-catalog';
import { StockLevels } from '../src/modules/inventory/application/stock-levels';
import { PrismaService } from '../src/shared/database/prisma.service';
import { startTestApp, type TestApp } from './support/test-app';

describe('Produtos de exemplo (e2e, Postgres e Redis reais)', () => {
  let ctx: TestApp;
  let prisma: PrismaService;
  const get = (url: string) => request(ctx.app.getHttpServer()).get(url).expect(200);
  const slugs = SEED_PRODUCTS.map((p) => p.slug);
  const stockInSeed = SEED_PRODUCTS.flatMap((p) => p.variants).reduce((n, v) => n + v.stock, 0);
  const unitsInStock = async () =>
    (await prisma.inventoryLevel.aggregate({ _sum: { onHand: true } }))._sum.onHand;

  beforeAll(async () => {
    ctx = await startTestApp();
    prisma = ctx.app.get(PrismaService);
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it('sem admin ativo, recusa e não grava nada', async () => {
    await prisma.user.updateMany({ data: { status: 'DISABLED' } });

    await expect(seedCatalog(ctx.app)).rejects.toThrow('npm run admin:create');

    expect(await prisma.category.count()).toBe(0);
    await prisma.user.updateMany({ data: { status: 'ACTIVE' } });
  });

  it('se cair no meio, a execução seguinte completa sem repetir a entrada já feita', async () => {
    // Cai na terceira entrada: o caderno já saiu, e a caneta fica com uma cor sem estoque.
    const levels = ctx.app.get(StockLevels);
    const record = levels.record.bind(levels);
    const spy = jest
      .spyOn(levels, 'record')
      .mockImplementationOnce(record)
      .mockImplementationOnce(record)
      .mockRejectedValueOnce(new Error('queda'));
    await expect(seedCatalog(ctx.app)).rejects.toThrow('caneta-de-mesa: queda');
    spy.mockRestore();
    expect(await prisma.product.findUnique({ where: { slug: 'caneta-de-mesa' } })).toMatchObject({
      status: 'DRAFT',
    });

    const [notebook, ...others] = slugs;
    expect(await seedCatalog(ctx.app)).toEqual({ published: others, skipped: [notebook] });
    expect(await unitsInStock()).toBe(stockInSeed);
  });

  it('a vitrine mostra todos, com preço, estoque e categoria', async () => {
    const list = (await get('/products?limit=50')).body.items;
    expect(list.map((p: { slug: string }) => p.slug)).toEqual([...slugs].reverse());
    expect((await get('/products?category=mesa')).body.items).toHaveLength(4);

    const shelf = (await get('/products/prateleira-de-mesa')).body;
    expect(shelf).toMatchObject({ priceFromCents: 58900, inStock: true });
    const stock = Object.fromEntries(
      shelf.variants.map((v: { sku: string; stock: string }) => [v.sku, v.stock]),
    );
    expect(stock).toMatchObject({
      'PRA-NOG-90': 'IN_STOCK',
      'PRA-NOG-120': 'LOW_STOCK',
      'PRA-PRE-120': 'OUT_OF_STOCK',
    });
    expect((await get('/products/bandeja-organizadora')).body.inStock).toBe(false);
  });

  it('rodar de novo não duplica, não soma estoque e respeita o que mudou', async () => {
    await prisma.product.update({
      where: { slug: 'caderno-pautado' },
      data: { status: 'ARCHIVED', name: 'Caderno do dono' },
    });

    expect(await seedCatalog(ctx.app)).toEqual({ published: [], skipped: slugs });

    expect(await prisma.product.count()).toBe(slugs.length);
    expect(await unitsInStock()).toBe(stockInSeed);
    expect(await prisma.product.findUnique({ where: { slug: 'caderno-pautado' } })).toMatchObject({
      status: 'ARCHIVED',
      name: 'Caderno do dono',
    });
  });

  it('republica o exemplo despublicado, menos o que teve variante arquivada', async () => {
    const unpublish = (slug: string) =>
      prisma.product.update({ where: { slug }, data: { status: 'DRAFT' } });
    await unpublish('porta-canetas');
    const { id } = await unpublish('tapete-de-mesa');
    await prisma.productVariant.updateMany({
      where: { productId: id },
      data: { status: 'ARCHIVED' },
    });

    expect((await seedCatalog(ctx.app)).published).toEqual(['porta-canetas']);

    expect(await unitsInStock()).toBe(stockInSeed);
  });

  it('não publica o rascunho de outra pessoa que usa o mesmo slug', async () => {
    const lamp = await prisma.product.update({
      where: { slug: 'luminaria-de-mesa' },
      data: { status: 'DRAFT' },
      include: { variants: true },
    });
    await prisma.productVariant.update({
      where: { id: lamp.variants[0].id },
      data: { sku: 'SKU-DO-DONO' },
    });

    expect((await seedCatalog(ctx.app)).skipped).toContain('luminaria-de-mesa');

    expect(await prisma.product.findUnique({ where: { id: lamp.id } })).toMatchObject({
      status: 'DRAFT',
    });
  });
});
