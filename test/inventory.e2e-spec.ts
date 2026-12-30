import request from 'supertest';
import { StockReservations } from '../src/modules/inventory/application/stock-reservations';
import { PrismaService } from '../src/shared/database/prisma.service';
import { ADMIN_EMAIL, startTestApp, type TestApp } from './support/test-app';

describe('Estoque (e2e, Postgres e Redis reais)', () => {
  let ctx: TestApp;
  let prisma: PrismaService;
  const http = () => request(ctx.app.getHttpServer());
  const admin = {
    get: (url: string) => http().get(url).auth(ctx.adminToken, { type: 'bearer' }),
    post: (url: string, body?: object) =>
      http().post(url).auth(ctx.adminToken, { type: 'bearer' }).send(body),
  };
  const move = (variantId: string, type: 'RECEIPT' | 'ADJUSTMENT', quantity: number) =>
    admin.post(`/admin/inventory/${variantId}/movements`, { type, quantity, reason: 'e2e' });

  let seq = 0;
  const newCustomer = async () => {
    // O cadastro tem limite por IP; esta suíte cria dezenas de clientes.
    await ctx.resetRateLimits();
    const { accessToken: token } = (
      await http()
        .post('/auth/register')
        .send({ email: `estoque${++seq}@e2e.test`, password: 'senha-forte-1', name: 'Ana' })
        .expect(201)
    ).body as { accessToken: string };
    return {
      token,
      get: () => http().get('/me/cart').auth(token, { type: 'bearer' }),
      put: (variantId: string, quantity: number) =>
        http()
          .put(`/me/cart/items/${variantId}`)
          .auth(token, { type: 'bearer' })
          .send({ quantity }),
      removeItem: (variantId: string) =>
        http().delete(`/me/cart/items/${variantId}`).auth(token, { type: 'bearer' }),
      clear: () => http().delete('/me/cart').auth(token, { type: 'bearer' }),
    };
  };

  let categoryId: string;
  let products = 0;
  /** Produto publicado com uma variante por cor; devolve os ids das variantes. */
  const newProduct = async (colors = ['Azul']) => {
    const slug = `produto-${++products}`;
    const product = (
      await admin
        .post('/admin/products', {
          name: slug,
          slug,
          categoryId,
          options: [{ name: 'Cor', values: colors }],
          variants: colors.map((c) => ({
            sku: `${slug}-${c}`,
            priceCents: 1000,
            options: { Cor: c },
          })),
        })
        .expect(201)
    ).body as { id: string; slug: string; variants: { id: string }[] };
    await admin.post(`/admin/products/${product.id}/publish`).expect(200);
    return { slug: product.slug, ids: product.variants.map((v) => v.id) };
  };
  const level = async (variantId: string) =>
    (await admin.get(`/admin/inventory/${variantId}`).expect(200)).body as {
      onHand: number;
      reserved: number;
      available: number;
      status: string;
      movements: { type: string; delta: number; onHandAfter: number; actorId: string }[];
    };

  beforeAll(async () => {
    ctx = await startTestApp();
    prisma = ctx.app.get(PrismaService);
    categoryId = (await admin.post('/admin/categories', { name: 'Estoque' }).expect(201)).body.id;
  });

  afterAll(async () => {
    await ctx?.close();
  });

  describe('gestão', () => {
    it('401 sem login e 403 para cliente', async () => {
      const [variant] = (await newProduct()).ids;
      const customer = await newCustomer();

      await http().get(`/admin/inventory/${variant}`).expect(401);
      for (const req of [
        http().get(`/admin/inventory/${variant}`),
        http()
          .post(`/admin/inventory/${variant}/movements`)
          .send({ type: 'RECEIPT', quantity: 1, reason: 'x' }),
      ]) {
        await req.auth(customer.token, { type: 'bearer' }).expect(403);
      }
    });

    it('variante sem saldo tem estoque 0; variante inexistente é 404', async () => {
      const [variant] = (await newProduct()).ids;
      const missing = '01900000-0000-7000-8000-000000000000';

      expect(await level(variant)).toEqual({
        variantId: variant,
        onHand: 0,
        reserved: 0,
        available: 0,
        status: 'OUT_OF_STOCK',
        movements: [],
      });
      await admin.get(`/admin/inventory/${missing}`).expect(404);
      await move(missing, 'RECEIPT', 1).expect(404);
      await admin.get('/admin/inventory/nao-e-uuid').expect(400);
    });

    it('entrada e ajuste somam no saldo e ficam no histórico com autor e saldo final', async () => {
      const [variant] = (await newProduct()).ids;
      const { id: adminId } = await prisma.user.findUniqueOrThrow({
        where: { email: ADMIN_EMAIL },
      });

      await move(variant, 'RECEIPT', 10).expect(201);
      const res = await move(variant, 'ADJUSTMENT', -3).expect(201);

      expect(res.body).toMatchObject({ onHand: 7, reserved: 0, available: 7, status: 'IN_STOCK' });
      expect(res.body.movements).toEqual([
        expect.objectContaining({
          type: 'ADJUSTMENT',
          delta: -3,
          onHandAfter: 7,
          actorId: adminId,
        }),
        expect.objectContaining({ type: 'RECEIPT', delta: 10, onHandAfter: 10, actorId: adminId }),
      ]);
    });

    it('400 para movimento malformado, sem mexer no saldo', async () => {
      const [variant] = (await newProduct()).ids;
      const url = `/admin/inventory/${variant}/movements`;

      for (const body of [
        { type: 'RECEIPT', quantity: 0, reason: 'x' },
        { type: 'RECEIPT', quantity: -1, reason: 'x' },
        { type: 'ADJUSTMENT', quantity: 0, reason: 'x' },
        { type: 'RECEIPT', quantity: 1.5, reason: 'x' },
        { type: 'RECEIPT', quantity: 100_001, reason: 'x' },
        { type: 'RECEIPT', quantity: 1 },
        { type: 'RECEIPT', quantity: 1, reason: '   ' },
        { type: 'SALE', quantity: 1, reason: 'x' },
        { type: 'RECEIPT', quantity: 1, reason: 'x', actorId: variant },
      ]) {
        await admin.post(url, body).expect(400);
      }
      expect(await level(variant)).toMatchObject({ onHand: 0, movements: [] });
    });

    it('422 para ajuste que deixaria o estoque negativo, sem gravar nada', async () => {
      const [variant] = (await newProduct()).ids;
      await move(variant, 'RECEIPT', 2).expect(201);

      const res = await move(variant, 'ADJUSTMENT', -3).expect(422);

      expect(res.body.message).toBe('O ajuste deixaria o estoque negativo');
      expect(await level(variant)).toMatchObject({ onHand: 2 });
      expect((await level(variant)).movements).toHaveLength(1);
    });

    it('ajustes simultâneos nunca deixam o saldo negativo, e o histórico fecha com o saldo', async () => {
      const [variant] = (await newProduct()).ids;
      await move(variant, 'RECEIPT', 10).expect(201);

      // 15 baixas de 1 ao mesmo tempo para 10 unidades: só 10 passam.
      const results = await Promise.all(
        Array.from({ length: 15 }, () => move(variant, 'ADJUSTMENT', -1)),
      );

      const statuses = results.map((r) => r.status);
      expect(statuses.filter((s) => s === 201)).toHaveLength(10);
      expect(statuses.filter((s) => s === 422)).toHaveLength(5);
      const { _sum } = await prisma.stockMovement.aggregate({
        where: { variantId: variant },
        _sum: { delta: true },
      });
      expect(_sum.delta).toBe(0);
      expect(await level(variant)).toMatchObject({ onHand: 0 });
    });

    it('o banco recusa saldo negativo, movimento sem efeito e reserva vazia (CHECK)', async () => {
      const [variant] = (await newProduct()).ids;
      await move(variant, 'RECEIPT', 5).expect(201);
      const [movement] = await prisma.stockMovement.findMany({ where: { variantId: variant } });
      const actorId = movement.actorId;

      await expect(
        prisma.inventoryLevel.update({ where: { variantId: variant }, data: { onHand: -1 } }),
      ).rejects.toThrow(/inventory_levels_on_hand_check/);
      for (const data of [
        { type: 'ADJUSTMENT' as const, delta: 0, onHandAfter: 5 },
        { type: 'RECEIPT' as const, delta: -1, onHandAfter: 4 },
      ]) {
        await expect(
          prisma.stockMovement.create({
            data: { ...data, variantId: variant, reason: 'x', actorId },
          }),
        ).rejects.toThrow(/stock_movements_delta_check/);
      }
      await expect(
        prisma.stockReservation.create({
          data: {
            holder: 'cart:x',
            variantId: variant,
            quantity: 0,
            heldSince: new Date(),
            expiresAt: new Date(),
          },
        }),
      ).rejects.toThrow(/stock_reservations_quantity_check/);
      const heldSince = new Date();
      await expect(
        prisma.stockReservation.create({
          data: {
            holder: 'cart:x',
            variantId: variant,
            quantity: 1,
            heldSince,
            expiresAt: new Date(heldSince.getTime() + 2 * 60 * 60 * 1000 + 1),
          },
        }),
      ).rejects.toThrow(/stock_reservations_hold_cap_check/);
    });

    it('o histórico é só de inclusão: o banco recusa alterar ou apagar movimento', async () => {
      const [variant] = (await newProduct()).ids;
      await move(variant, 'RECEIPT', 1).expect(201);
      const [{ id }] = await prisma.stockMovement.findMany({ where: { variantId: variant } });

      await expect(
        prisma.stockMovement.update({ where: { id }, data: { reason: 'outro' } }),
      ).rejects.toThrow(/só de inclusão/);
      await expect(prisma.stockMovement.delete({ where: { id } })).rejects.toThrow(
        /só de inclusão/,
      );
    });
  });

  describe('vitrine', () => {
    it('mostra a situação (disponível, últimas unidades, esgotado), nunca a quantidade', async () => {
      const { slug, ids } = await newProduct(['Azul', 'Preto', 'Verde']);
      const [azul, preta, verde] = ids;
      const listed = async () =>
        (
          (await http().get('/products?limit=50').expect(200)).body.items as {
            slug: string;
            inStock: boolean;
          }[]
        ).find((p) => p.slug === slug);

      expect(await listed()).toMatchObject({ inStock: false });
      await move(azul, 'RECEIPT', 10).expect(201);
      await move(preta, 'RECEIPT', 2).expect(201);

      const detail = (await http().get(`/products/${slug}`).expect(200)).body;
      expect(detail.inStock).toBe(true);
      expect(detail.variants.map((v: { id: string; stock: string }) => [v.id, v.stock])).toEqual([
        [azul, 'IN_STOCK'],
        [preta, 'LOW_STOCK'],
        [verde, 'OUT_OF_STOCK'],
      ]);
      expect(JSON.stringify(detail)).not.toMatch(/onHand|available"|reserved/);
      expect(await listed()).toMatchObject({ inStock: true });
    });

    it('reserva de carrinho tira da vitrine o que está preso', async () => {
      const { slug, ids } = await newProduct();
      await move(ids[0], 'RECEIPT', 2).expect(201);
      const customer = await newCustomer();

      await customer.put(ids[0], 2).expect(200);

      expect((await http().get(`/products/${slug}`)).body.variants[0].stock).toBe('OUT_OF_STOCK');
      await customer.removeItem(ids[0]).expect(204);
      expect((await http().get(`/products/${slug}`)).body.variants[0].stock).toBe('LOW_STOCK');
    });
  });

  describe('reserva no carrinho', () => {
    it('422 sem estoque, sem criar o item', async () => {
      const [variant] = (await newProduct()).ids;
      const customer = await newCustomer();

      const res = await customer.put(variant, 1).expect(422);

      expect(res.body.message).toBe('Estoque insuficiente para esta quantidade');
      expect((await customer.get()).body.items).toEqual([]);
    });

    it('pôr, mudar, tirar e esvaziar acompanham a reserva', async () => {
      const [a, b] = (await newProduct(['Azul', 'Preto'])).ids;
      await move(a, 'RECEIPT', 5).expect(201);
      await move(b, 'RECEIPT', 5).expect(201);
      const customer = await newCustomer();

      const res = await customer.put(a, 3).expect(200);
      expect(res.body.items[0]).toMatchObject({
        reserved: true,
        reservedUntil: expect.any(String),
      });
      expect(await level(a)).toMatchObject({ onHand: 5, reserved: 3, available: 2 });

      await customer.put(a, 1).expect(200);
      expect(await level(a)).toMatchObject({ reserved: 1 });
      await customer.put(a, 6).expect(422);
      expect((await customer.get()).body.items[0].quantity).toBe(1);

      await customer.put(b, 2).expect(200);
      await customer.removeItem(a).expect(204);
      expect(await level(a)).toMatchObject({ reserved: 0 });
      await customer.clear().expect(204);
      expect(await level(b)).toMatchObject({ reserved: 0 });
    });

    it('reservas simultâneas de clientes diferentes nunca passam do estoque', async () => {
      const [variant, filler] = (await newProduct(['Azul', 'Preto'])).ids;
      const units = 3;
      await move(variant, 'RECEIPT', units).expect(201);
      await move(filler, 'RECEIPT', 100).expect(201);
      const customers: Awaited<ReturnType<typeof newCustomer>>[] = [];
      for (let i = 0; i < 30; i++) {
        const customer = await newCustomer();
        await customer.put(filler, 1).expect(200); // o carrinho já existe
        customers.push(customer);
      }
      const userIds = (
        await prisma.cartItem.findMany({ where: { variantId: filler }, select: { userId: true } })
      ).map((row) => row.userId);

      // Segura as linhas dos 30 carrinhos: os pedidos param na trava do carrinho e, soltos de
      // uma vez, chegam juntos ao estoque. Sem a trava do saldo, vários passam do físico.
      let results: request.Response[] = [];
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT user_id FROM carts WHERE user_id = ANY(${userIds}::uuid[]) FOR UPDATE`;
        const pending = Promise.all(customers.map((c) => c.put(variant, 1)));
        await new Promise((resolve) => setTimeout(resolve, 1000));
        void pending.then((done) => (results = done));
      });
      while (results.length === 0) await new Promise((resolve) => setTimeout(resolve, 50));

      const statuses = results.map((r) => r.status);
      expect(statuses.filter((s) => s === 200)).toHaveLength(units);
      expect(statuses.filter((s) => s === 422)).toHaveLength(30 - units);
      expect(await level(variant)).toMatchObject({ reserved: units, available: 0 });
      expect(await prisma.cartItem.count({ where: { variantId: variant } })).toBe(units);
    });

    it('mudar e tirar o mesmo item ao mesmo tempo não se travam em ciclo (sem 500)', async () => {
      const [variant] = (await newProduct()).ids;
      await move(variant, 'RECEIPT', 10).expect(201);
      const customer = await newCustomer();
      await customer.put(variant, 2).expect(200);

      // Segura a linha da reserva: o PUT para nela já com o carrinho travado; o DELETE chega
      // depois. Sem a trava do carrinho no DELETE, ele prendia o item e o par terminava em
      // deadlock (500 no PUT).
      let results: request.Response[] = [];
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM stock_reservations WHERE variant_id = ${variant}::uuid FOR UPDATE`;
        // O supertest só envia no `then`: dispara já, para o PUT chegar antes do DELETE.
        const put = customer.put(variant, 3).then((r) => r);
        await new Promise((resolve) => setTimeout(resolve, 400));
        const del = customer.removeItem(variant).then((r) => r);
        await new Promise((resolve) => setTimeout(resolve, 400));
        void Promise.all([put, del]).then((done) => (results = done));
      });
      while (results.length === 0) await new Promise((resolve) => setTimeout(resolve, 50));

      expect(results.map((r) => r.status)).toEqual([200, 204]);
      expect((await customer.get()).body.items).toEqual([]);
      expect(await level(variant)).toMatchObject({ reserved: 0 });
    });

    it('reserva vencida deixa de segurar o estoque; a limpeza apaga a linha', async () => {
      const [variant] = (await newProduct()).ids;
      await move(variant, 'RECEIPT', 2).expect(201);
      const ana = await newCustomer();
      const bia = await newCustomer();
      await ana.put(variant, 2).expect(200);
      await bia.put(variant, 1).expect(422);

      // Simula os 30 minutos sem mexer no carrinho (e mais 31, para a limpeza poder apagar).
      await prisma.stockReservation.updateMany({
        where: { variantId: variant },
        data: {
          heldSince: new Date(Date.now() - 61 * 60 * 1000),
          expiresAt: new Date(Date.now() - 31 * 60 * 1000),
        },
      });

      expect((await ana.get()).body).toMatchObject({
        items: [expect.objectContaining({ reserved: false, reservedUntil: null })],
        hasUnreservedItems: true,
      });
      await bia.put(variant, 2).expect(200);
      // A Ana tenta renovar, mas a Bia já levou as unidades.
      await ana.put(variant, 2).expect(422);

      expect(await ctx.app.get(StockReservations).releaseExpired()).toBeGreaterThanOrEqual(1);
      expect(await prisma.stockReservation.count({ where: { variantId: variant } })).toBe(1);
    });

    it('teto de 2 h: renovar ou tirar e pôr não passa dele; depois, espera de 30 min', async () => {
      const [variant] = (await newProduct()).ids;
      await move(variant, 'RECEIPT', 1).expect(201);
      const ana = await newCustomer();
      const bia = await newCustomer();
      await ana.put(variant, 1).expect(200);
      const minutesAgo = (m: number) => new Date(Date.now() - m * 60 * 1000);
      const setHold = (heldSince: Date, expiresAt: Date) =>
        prisma.stockReservation.updateMany({
          where: { variantId: variant },
          data: { heldSince, expiresAt },
        });

      // Reserva começou há 119 min: renovar para no teto (daqui a 1 min), não em 30 min.
      const heldSince = minutesAgo(119);
      const cap = heldSince.getTime() + 2 * 60 * 60 * 1000;
      await setHold(heldSince, minutesAgo(-1));
      const renewed = await ana.put(variant, 1).expect(200);
      expect(Date.parse(renewed.body.items[0].reservedUntil)).toBe(cap);

      // Tirar e pôr de novo continua a mesma reserva: o teto não zera.
      await ana.removeItem(variant).expect(204);
      const again = await ana.put(variant, 1).expect(200);
      expect(Date.parse(again.body.items[0].reservedUntil)).toBe(cap);

      // Passou do teto: a Ana espera 30 min, mesmo com a unidade livre; a Bia pode levar.
      await setHold(minutesAgo(121), minutesAgo(1));
      const refused = await ana.put(variant, 1).expect(422);
      expect(refused.body.message).toMatch(/limite de 2 horas/);
      await bia.put(variant, 1).expect(200);
      await bia.removeItem(variant).expect(204);

      // Acabou a espera: a Ana reserva de novo, com teto novo.
      await prisma.stockReservation.updateMany({
        where: { variantId: variant, holder: { startsWith: 'cart:' } },
        data: { heldSince: minutesAgo(151), expiresAt: minutesAgo(31) },
      });
      await ana.put(variant, 1).expect(200);
    });

    it('429 depois de 100 alterações do carrinho em 10 min, sem reservar nada', async () => {
      const [variant] = (await newProduct()).ids;
      await move(variant, 'RECEIPT', 10).expect(201);
      const customer = await newCustomer();
      for (let i = 0; i < 100; i++) await customer.put(variant, (i % 10) + 1).expect(200);

      const res = await customer.put(variant, 3).expect(429);

      expect(res.headers['retry-after']).toBeDefined();
      expect(await level(variant)).toMatchObject({ reserved: 10 });
    });

    it('baixar a quantidade sempre pode, mesmo depois de um ajuste que tirou o estoque', async () => {
      const [variant] = (await newProduct()).ids;
      await move(variant, 'RECEIPT', 4).expect(201);
      const customer = await newCustomer();
      await customer.put(variant, 4).expect(200);
      // Achou 3 unidades a menos na contagem: o físico fica abaixo do reservado.
      await move(variant, 'ADJUSTMENT', -3).expect(201);

      expect(await level(variant)).toMatchObject({ onHand: 1, reserved: 4, available: 0 });
      await customer.put(variant, 4).expect(200);
      await customer.put(variant, 2).expect(200);
      // Voltar a subir esbarra no físico de agora (1 unidade).
      await customer.put(variant, 3).expect(422);
      await customer.put(variant, 1).expect(200);
    });
  });
});
