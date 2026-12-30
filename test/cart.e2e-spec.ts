import request from 'supertest';
import { MAX_ITEMS_PER_CART } from '../src/modules/cart/cart-rules';
import { PrismaService } from '../src/shared/database/prisma.service';
import { startTestApp, type TestApp } from './support/test-app';

describe('Carrinho (e2e, Postgres e Redis reais)', () => {
  let ctx: TestApp;
  const http = () => request(ctx.app.getHttpServer());
  const admin = {
    post: (url: string, body?: object) =>
      http().post(url).auth(ctx.adminToken, { type: 'bearer' }).send(body),
    patch: (url: string, body: object) =>
      http().patch(url).auth(ctx.adminToken, { type: 'bearer' }).send(body),
    put: (url: string, body: object) =>
      http().put(url).auth(ctx.adminToken, { type: 'bearer' }).send(body),
  };

  let seq = 0;
  const newCustomer = async () => {
    const { accessToken: token } = (
      await http()
        .post('/auth/register')
        .send({ email: `carrinho${++seq}@e2e.test`, password: 'senha-forte-1', name: 'Ana' })
        .expect(201)
    ).body as { accessToken: string };
    return {
      get: () => http().get('/me/cart').auth(token, { type: 'bearer' }),
      put: (variantId: string, body: object) =>
        http().put(`/me/cart/items/${variantId}`).auth(token, { type: 'bearer' }).send(body),
      removeItem: (variantId: string) =>
        http().delete(`/me/cart/items/${variantId}`).auth(token, { type: 'bearer' }),
      clear: () => http().delete('/me/cart').auth(token, { type: 'bearer' }),
    };
  };

  type Variant = { id: string; sku: string };
  let categoryId: string;
  /** Cria um produto com estas variantes (preço em centavos), põe 100 unidades de cada no estoque e publica se pedido. */
  const createProduct = async (
    slug: string,
    variants: { sku: string; priceCents: number; options: Record<string, string> }[],
    options: { name: string; values: string[] }[],
    publish = true,
  ) => {
    const product = (
      await admin
        .post('/admin/products', { name: slug, slug, categoryId, options, variants })
        .expect(201)
    ).body as { id: string; variants: Variant[] };
    for (const variant of product.variants) {
      await admin
        .post(`/admin/inventory/${variant.id}/movements`, {
          type: 'RECEIPT',
          quantity: 100,
          reason: 'carga do e2e',
        })
        .expect(201);
    }
    if (publish) await admin.post(`/admin/products/${product.id}/publish`).expect(200);
    return product;
  };

  let camiseta: { id: string; variants: Variant[] };
  let azul: Variant;
  let preta: Variant;

  beforeAll(async () => {
    ctx = await startTestApp();
    categoryId = (await admin.post('/admin/categories', { name: 'Roupas' }).expect(201)).body.id;
    camiseta = await createProduct(
      'camiseta',
      [
        { sku: 'CAM-AZ', priceCents: 5990, options: { Cor: 'Azul' } },
        { sku: 'CAM-PR', priceCents: 6490, options: { Cor: 'Preto' } },
      ],
      [{ name: 'Cor', values: ['Azul', 'Preto'] }],
    );
    [azul, preta] = camiseta.variants;
  });

  beforeEach(async () => {
    await ctx.resetRateLimits();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it('401 sem login', async () => {
    await http().get('/me/cart').expect(401);
    await http().put(`/me/cart/items/${azul.id}`).send({ quantity: 1 }).expect(401);
    await http().delete('/me/cart').expect(401);
  });

  it('cliente novo vê o carrinho vazio', async () => {
    const customer = await newCustomer();

    expect((await customer.get().expect(200)).body).toEqual({
      items: [],
      subtotalCents: 0,
      totalQuantity: 0,
      hasUnavailableItems: false,
      hasUnreservedItems: false,
    });
  });

  it('põe itens com o preço do catálogo e o total calculado no servidor', async () => {
    const customer = await newCustomer();

    await customer.put(azul.id, { quantity: 2 }).expect(200);
    const res = await customer.put(preta.id, { quantity: 1 }).expect(200);

    expect(res.body).toEqual({
      items: [
        {
          variantId: azul.id,
          sku: 'CAM-AZ',
          productName: 'camiseta',
          productSlug: 'camiseta',
          selection: { Cor: 'Azul' },
          quantity: 2,
          available: true,
          unitPriceCents: 5990,
          lineTotalCents: 11980,
          reserved: true,
          reservedUntil: expect.any(String),
        },
        expect.objectContaining({ variantId: preta.id, quantity: 1, lineTotalCents: 6490 }),
      ],
      subtotalCents: 11980 + 6490,
      totalQuantity: 3,
      hasUnavailableItems: false,
      hasUnreservedItems: false,
    });
    expect((await customer.get().expect(200)).body).toEqual(res.body);
  });

  it('o banco recusa quantidade fora de 1–10 mesmo sem passar pelo DTO (CHECK)', async () => {
    const customer = await newCustomer();
    await customer.put(azul.id, { quantity: 1 }).expect(200);
    const prisma = ctx.app.get(PrismaService);
    const [{ userId }] = await prisma.cartItem.findMany({
      where: { variantId: azul.id },
      orderBy: { createdAt: 'desc' },
      take: 1,
    });

    for (const quantity of [0, 11]) {
      await expect(
        prisma.cartItem.update({
          where: { userId_variantId: { userId, variantId: azul.id } },
          data: { quantity },
        }),
      ).rejects.toThrow(/cart_items_quantity_check/);
    }
  });

  it('PUT repetido troca a quantidade, sem duplicar o item', async () => {
    const customer = await newCustomer();
    await customer.put(azul.id, { quantity: 2 }).expect(200);

    const res = await customer.put(azul.id, { quantity: 5 }).expect(200);

    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].quantity).toBe(5);
  });

  it('400 para quantidade fora de 1–10 e para preço ou campo extra no corpo', async () => {
    const customer = await newCustomer();

    for (const body of [
      { quantity: 0 },
      { quantity: 11 },
      { quantity: 1.5 },
      { quantity: '2' },
      {},
      { quantity: 1, priceCents: 1 },
    ]) {
      await customer.put(azul.id, body).expect(400);
    }
    await customer.put('nao-e-uuid', { quantity: 1 }).expect(400);
    expect((await customer.get()).body.items).toEqual([]);
  });

  it('422, com a mesma mensagem, para variante inexistente, arquivada ou de produto em rascunho', async () => {
    const customer = await newCustomer();
    const rascunho = await createProduct(
      'rascunho',
      [{ sku: 'RAS-1', priceCents: 100, options: {} }],
      [],
      false,
    );
    const bone = await createProduct(
      'bone',
      [
        { sku: 'BON-1', priceCents: 100, options: { Cor: 'Azul' } },
        { sku: 'BON-2', priceCents: 100, options: { Cor: 'Preto' } },
      ],
      [{ name: 'Cor', values: ['Azul', 'Preto'] }],
    );
    await admin.post(`/admin/variants/${bone.variants[1].id}/archive`).expect(200);

    for (const variantId of [
      '01900000-0000-7000-8000-000000000000',
      rascunho.variants[0].id,
      bone.variants[1].id,
    ]) {
      const res = await customer.put(variantId, { quantity: 1 }).expect(422);
      expect(res.body.message).toBe('Variante indisponível para compra');
    }
  });

  it('o preço é sempre o atual; item que deixa de estar à venda fica marcado e fora do total', async () => {
    const customer = await newCustomer();
    const meia = await createProduct(
      'meia',
      [
        { sku: 'MEI-1', priceCents: 1000, options: { Cor: 'Azul' } },
        { sku: 'MEI-2', priceCents: 2000, options: { Cor: 'Preto' } },
      ],
      [{ name: 'Cor', values: ['Azul', 'Preto'] }],
    );
    await customer.put(meia.variants[0].id, { quantity: 2 }).expect(200);
    await customer.put(meia.variants[1].id, { quantity: 1 }).expect(200);

    await admin.patch(`/admin/variants/${meia.variants[0].id}`, { priceCents: 1500 }).expect(200);
    await admin.post(`/admin/variants/${meia.variants[1].id}/archive`).expect(200);
    const res = await customer.get().expect(200);

    expect(res.body.items).toEqual([
      expect.objectContaining({ quantity: 2, unitPriceCents: 1500, lineTotalCents: 3000 }),
      expect.objectContaining({
        variantId: meia.variants[1].id,
        available: false,
        unitPriceCents: null,
        lineTotalCents: null,
      }),
    ]);
    expect(res.body).toMatchObject({
      subtotalCents: 3000,
      totalQuantity: 2,
      hasUnavailableItems: true,
    });
    // Item indisponível não muda de quantidade, mas pode sair.
    await customer.put(meia.variants[1].id, { quantity: 2 }).expect(422);
    await customer.removeItem(meia.variants[1].id).expect(204);
  });

  it('cada cliente só vê e mexe no próprio carrinho', async () => {
    const ana = await newCustomer();
    const bia = await newCustomer();
    await ana.put(azul.id, { quantity: 3 }).expect(200);

    expect((await bia.get().expect(200)).body.items).toEqual([]);
    await bia.removeItem(azul.id).expect(404);
    await bia.clear().expect(204);

    expect((await ana.get()).body.items).toEqual([
      expect.objectContaining({ variantId: azul.id, quantity: 3 }),
    ]);
  });

  it('remove um item (404 se não está lá) e esvazia o carrinho', async () => {
    const customer = await newCustomer();
    await customer.put(azul.id, { quantity: 1 }).expect(200);
    await customer.put(preta.id, { quantity: 1 }).expect(200);

    await customer.removeItem(azul.id).expect(204);
    await customer.removeItem(azul.id).expect(404);
    expect((await customer.get()).body.items).toHaveLength(1);

    await customer.clear().expect(204);
    await customer.clear().expect(204);
    expect((await customer.get()).body.items).toEqual([]);
  });

  it('conta sem perfil de cliente (admin) não tem carrinho', async () => {
    await admin.put(`/me/cart/items/${azul.id}`, { quantity: 1 }).expect(404);
  });

  it(`teto de ${MAX_ITEMS_PER_CART} itens diferentes vale com pedidos simultâneos`, async () => {
    const customer = await newCustomer();
    const sizes = Array.from({ length: 12 }, (_, i) => `T${i}`);
    const colors = ['A', 'B', 'C', 'D', 'E'];
    const kit = await createProduct(
      'kit',
      sizes.flatMap((t) =>
        colors.map((c) => ({ sku: `KIT-${t}-${c}`, priceCents: 100, options: { T: t, C: c } })),
      ),
      [
        { name: 'T', values: sizes },
        { name: 'C', values: colors },
      ],
    );
    const ids = kit.variants.map((v) => v.id);
    const free = 10;
    for (const id of ids.slice(0, MAX_ITEMS_PER_CART - free)) {
      await customer.put(id, { quantity: 1 }).expect(200);
    }

    // 20 itens novos ao mesmo tempo para 10 vagas: só 10 entram.
    const results = await Promise.all(
      ids.slice(MAX_ITEMS_PER_CART - free).map((id) => customer.put(id, { quantity: 1 })),
    );

    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(free);
    expect(statuses.filter((s) => s === 422)).toHaveLength(ids.length - MAX_ITEMS_PER_CART);
    expect((await customer.get()).body.items).toHaveLength(MAX_ITEMS_PER_CART);
    // No teto, mudar a quantidade de um item que já está lá continua valendo.
    await customer.put(ids[0], { quantity: 4 }).expect(200);
  });
});
