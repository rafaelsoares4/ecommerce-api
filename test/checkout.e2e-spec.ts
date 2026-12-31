import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/shared/database/prisma.service';
import { ADDRESS, openShop, type Customer, type OrderBody, type Shop } from './support/shop';
import { startTestApp, type TestApp } from './support/test-app';

describe('Frete e checkout (e2e, Postgres e Redis reais)', () => {
  let ctx: TestApp;
  let shop: Shop;
  let prisma: PrismaService;

  beforeAll(async () => {
    ctx = await startTestApp();
    prisma = ctx.app.get(PrismaService);
    shop = await openShop(ctx);
  });

  afterAll(async () => {
    await ctx?.close();
  });

  describe('frete', () => {
    it('401 sem login, 403 para cliente', async () => {
      await shop.http().get('/admin/shipping/rates').expect(401);
      const customer = await shop.newCustomer();
      await customer.get('/admin/shipping/rates').expect(403);
      await customer.put('/admin/shipping/rates/PE', { priceCents: 0 }).expect(403);
      await customer.delete('/admin/shipping/rates/PE').expect(403);
    });

    it('valor da UF vale para ela; sem valor volta ao padrão; acima do mínimo é grátis', async () => {
      const variant = await shop.newVariant(20, 10_000);
      const customer = await shop.newCustomer();
      const preview = async () =>
        (await customer.get(`/me/checkout?addressId=${customer.addressId}`).expect(200)).body as {
          subtotalCents: number;
          shippingCents: number;
          totalCents: number;
        };
      await customer.cart(variant.id, 1);

      await shop.admin().put('/admin/shipping/rates/pe', { priceCents: 1200 }).expect(200);
      expect(await preview()).toMatchObject({ shippingCents: 1200, totalCents: 11_200 });
      expect((await shop.admin().get('/admin/shipping/rates').expect(200)).body).toEqual({
        defaultCents: 1990,
        freeAboveCents: 29_900,
        items: [{ state: 'PE', priceCents: 1200 }],
      });

      await shop.admin().delete('/admin/shipping/rates/PE').expect(204);
      await shop.admin().delete('/admin/shipping/rates/PE').expect(404);
      expect(await preview()).toMatchObject({ shippingCents: 1990 });

      await customer.cart(variant.id, 3);
      expect(await preview()).toMatchObject({ subtotalCents: 30_000, shippingCents: 0 });
    });

    it('recusa UF inexistente e valor inválido', async () => {
      await shop.admin().put('/admin/shipping/rates/XX', { priceCents: 1 }).expect(400);
      await shop.admin().put('/admin/shipping/rates/PE', { priceCents: -1 }).expect(400);
      await shop.admin().put('/admin/shipping/rates/PE', { priceCents: 1, extra: 1 }).expect(400);
    });
  });

  describe('checkout', () => {
    it('cria o pedido com preço e endereço congelados, esvazia o carrinho e passa a reserva', async () => {
      const variant = await shop.newVariant();
      const customer = await shop.newCustomer();
      const created = await shop.order(customer, variant.id, 2);

      expect(created).toMatchObject({
        status: 'PENDING',
        subtotalCents: 2000,
        shippingCents: 1990,
        totalCents: 3990,
        paidAt: null,
        refundPending: false,
        items: [{ variantId: variant.id, sku: variant.sku, unitPriceCents: 1000, quantity: 2 }],
        address: { ...ADDRESS, complement: null },
        history: [{ status: 'PENDING' }],
      });
      const left = new Date(created.payUntil ?? 0).getTime() - Date.now();
      expect(left).toBeGreaterThan(29 * 60_000);
      expect(left).toBeLessThanOrEqual(30 * 60_000);
      expect((await customer.get('/me/cart').expect(200)).body).toMatchObject({ items: [] });
      expect(await shop.level(variant.id)).toMatchObject({ onHand: 10, reserved: 2, available: 8 });

      // Mudar o preço e apagar o endereço não muda o pedido.
      await shop.admin().patch(`/admin/variants/${variant.id}`, { priceCents: 9999 }).expect(200);
      await customer.delete(`/me/addresses/${customer.addressId}`).expect(204);
      expect((await customer.get(`/me/orders/${created.id}`).expect(200)).body).toEqual(created);
    });

    it('exige Idempotency-Key e corpo estrito', async () => {
      const customer = await shop.newCustomer();
      const body = { addressId: customer.addressId, expectedTotalCents: 1 };
      await customer.post('/me/orders', body).expect(400);
      await customer
        .post('/me/orders', { ...body, userId: 'x' })
        .set('Idempotency-Key', randomUUID())
        .expect(400);
      await shop.http().post('/me/orders').send(body).expect(401);
    });

    it('repetir a chave devolve o mesmo pedido; com outros dados, 422', async () => {
      const variant = await shop.newVariant();
      const customer = await shop.newCustomer();
      await customer.cart(variant.id, 1);
      const key = randomUUID();

      const first = (await customer.place(2990, key).expect(201)).body as OrderBody;
      const second = (await customer.place(2990, key).expect(201)).body as OrderBody;
      expect(second.id).toBe(first.id);
      await customer.place(2991, key).expect(422);
      expect(await shop.level(variant.id)).toMatchObject({ reserved: 1 });
    });

    it('a mesma chave de outro cliente não alcança o pedido', async () => {
      const variant = await shop.newVariant();
      const [a, b] = [await shop.newCustomer(), await shop.newCustomer()];
      const key = randomUUID();
      await a.cart(variant.id, 1);
      await b.cart(variant.id, 1);
      const first = (await a.place(2990, key).expect(201)).body as OrderBody;
      const second = (await b.place(2990, key).expect(201)).body as OrderBody;
      expect(second.id).not.toBe(first.id);
    });

    it('envios simultâneos com a mesma chave criam um pedido só', async () => {
      const variant = await shop.newVariant();
      const customer = await shop.newCustomer();
      await customer.cart(variant.id, 1);
      const key = randomUUID();
      // O `.then` dispara cada envio na hora (o supertest só envia quando alguém espera).
      const responses = await Promise.all(
        Array.from({ length: 5 }, () => customer.place(2990, key).then((r) => r)),
      );
      // Todos recebem o pedido: um 409 aqui faria o cliente comprar de novo com outra chave.
      expect(responses.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
      expect(new Set(responses.map((r) => (r.body as OrderBody).id)).size).toBe(1);
      expect(await shop.level(variant.id)).toMatchObject({ onHand: 10, reserved: 1 });
    });

    it('envios simultâneos com chaves diferentes não vendem o mesmo carrinho duas vezes', async () => {
      const variant = await shop.newVariant();
      const customer = await shop.newCustomer();
      await customer.cart(variant.id, 1);
      const responses = await Promise.all(
        Array.from({ length: 5 }, () => customer.place(2990).then((r) => r)),
      );
      expect(responses.filter((r) => r.status === 201)).toHaveLength(1);
      expect(responses.map((r) => r.status).filter((s) => s >= 500)).toEqual([]);
      expect(await shop.level(variant.id)).toMatchObject({ reserved: 1 });
    });

    it('409 se o total mudou, e nada é criado', async () => {
      const variant = await shop.newVariant();
      const customer = await shop.newCustomer();
      await customer.cart(variant.id, 1);
      await shop.admin().patch(`/admin/variants/${variant.id}`, { priceCents: 1500 }).expect(200);

      await customer.place(2990).expect(409);
      expect((await customer.get('/me/orders').expect(200)).body).toEqual({
        items: [],
        nextCursor: null,
      });
      expect((await customer.get('/me/cart').expect(200)).body).toMatchObject({
        items: [{ quantity: 1 }],
      });
      await customer.place(3490).expect(201);
    });

    it('422 com carrinho vazio, item arquivado ou sem estoque; endereço de outro é 404', async () => {
      const variant = await shop.newVariant(1);
      const [a, b] = [await shop.newCustomer(), await shop.newCustomer()];
      await a.place(1990).expect(422);

      await a.cart(variant.id, 1);
      await a.place(2990, randomUUID(), b.addressId).expect(404);
      await a.get(`/me/checkout?addressId=${b.addressId}`).expect(404);

      // A reserva do carrinho venceu e outro cliente levou a última unidade.
      await prisma.stockReservation.updateMany({
        where: { variantId: variant.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      await shop.order(b, variant.id, 1);
      await a.place(2990).expect(422);

      const archived = await shop.newVariant();
      const c = await shop.newCustomer();
      await c.cart(archived.id, 1);
      await shop.admin().post(`/admin/products/${archived.productId}/archive`).expect(200);
      await c.place(1990).expect(422);
      await c.place(2990).expect(422);
    });

    it('sem reserva no prazo, 10 clientes disputam 3 unidades e só 3 levam', async () => {
      const variant = await shop.newVariant(10);
      const customers: Customer[] = [];
      for (let i = 0; i < 10; i++) {
        const customer = await shop.newCustomer();
        await customer.cart(variant.id, 1);
        customers.push(customer);
      }
      // As reservas dos carrinhos venceram e um ajuste deixou só 3 unidades.
      await prisma.stockReservation.updateMany({
        where: { variantId: variant.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      await prisma.inventoryLevel.update({
        where: { variantId: variant.id },
        data: { onHand: 3 },
      });
      const statuses = await Promise.all(customers.map((c) => c.place(2990).then((r) => r.status)));
      expect(statuses.filter((status) => status === 201)).toHaveLength(3);
      expect(statuses.filter((status) => status === 422)).toHaveLength(7);
      expect(await shop.level(variant.id)).toMatchObject({ onHand: 3, reserved: 3 });
    });

    it('carrinhos com os mesmos itens em ordem inversa não se travam em ciclo', async () => {
      const [x, y] = [await shop.newVariant(50), await shop.newVariant(50)];
      const customers: Customer[] = [];
      for (let i = 0; i < 6; i++) {
        const customer = await shop.newCustomer();
        const ids = i % 2 === 0 ? [x.id, y.id] : [y.id, x.id];
        for (const id of ids) await customer.cart(id, 1);
        customers.push(customer);
      }
      const statuses = await Promise.all(customers.map((c) => c.place(3990).then((r) => r.status)));
      expect(statuses).toEqual(Array(6).fill(201));
    });

    it('no máximo 3 pedidos aguardando pagamento; cancelar um abre vaga', async () => {
      const variant = await shop.newVariant();
      const customer = await shop.newCustomer();
      const first = await shop.order(customer, variant.id, 1);
      await shop.order(customer, variant.id, 1);
      await shop.order(customer, variant.id, 1);
      await customer.cart(variant.id, 1);
      await customer.place(2990).expect(422);
      await customer.post(`/me/orders/${first.id}/cancel`).expect(200);
      await customer.place(2990).expect(201);
    });

    it('429 depois de 20 tentativas na hora', async () => {
      const customer = await shop.newCustomer();
      for (let i = 0; i < 20; i++) await customer.place(1).expect(422);
      const blocked = await customer.place(1).expect(429);
      expect(blocked.headers['retry-after']).toBeDefined();
    });
  });
});
