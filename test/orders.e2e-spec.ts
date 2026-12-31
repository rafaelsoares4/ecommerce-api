import { OrderLifecycle } from '../src/modules/orders/application/order-lifecycle';
import { PaymentRefusedError } from '../src/modules/orders/domain/order';
import { ROLE_PERMISSIONS } from '../src/shared/auth/permissions';
import { PrismaService } from '../src/shared/database/prisma.service';
import { openShop, type OrderBody, type Shop } from './support/shop';
import { startTestApp, type TestApp } from './support/test-app';

describe('Pedidos (e2e, Postgres e Redis reais)', () => {
  let ctx: TestApp;
  let shop: Shop;
  let prisma: PrismaService;
  let lifecycle: OrderLifecycle;

  beforeAll(async () => {
    ctx = await startTestApp();
    prisma = ctx.app.get(PrismaService);
    lifecycle = ctx.app.get(OrderLifecycle);
    shop = await openShop(ctx);
  });

  afterAll(async () => {
    await ctx?.close();
  });

  describe('ciclo do pedido', () => {
    it('pago dá baixa, enviado e entregue pelo admin, com o histórico', async () => {
      const variant = await shop.newVariant();
      const customer = await shop.newCustomer();
      const { id } = await shop.order(customer, variant.id, 2);
      await shop.admin().post(`/admin/orders/${id}/ship`).expect(422);

      await lifecycle.confirmPayment(id);
      const stock = await shop.level(variant.id);
      expect(stock).toMatchObject({ onHand: 8, reserved: 0, available: 8 });
      expect(stock.movements[0]).toMatchObject({ type: 'SALE', delta: -2 });

      await shop.admin().post(`/admin/orders/${id}/ship`).expect(200);
      await customer.post(`/me/orders/${id}/cancel`).expect(422);
      await shop.admin().post(`/admin/orders/${id}/cancel`).expect(422);
      const done = (await shop.admin().post(`/admin/orders/${id}/deliver`).expect(200))
        .body as OrderBody;
      expect(done.history.map((h) => h.to)).toEqual(['PENDING', 'PAID', 'SHIPPED', 'DELIVERED']);
      expect(done.history[1].actorId).toBeNull();

      const own = (await customer.get(`/me/orders/${id}`).expect(200)).body as OrderBody;
      expect(own).toMatchObject({ status: 'DELIVERED', payUntil: null });
      // O cliente não vê quem da equipe mexeu no pedido.
      expect(JSON.stringify(own)).not.toContain('actorId');
    });

    it('cancelado antes de pagar solta a reserva, sem mexer no físico', async () => {
      const variant = await shop.newVariant();
      const customer = await shop.newCustomer();
      const { id } = await shop.order(customer, variant.id, 2);
      const canceled = (await customer.post(`/me/orders/${id}/cancel`).expect(200))
        .body as OrderBody;
      expect(canceled).toMatchObject({
        status: 'CANCELED',
        cancelReason: 'CUSTOMER',
        refundPending: false,
      });
      expect(await shop.level(variant.id)).toMatchObject({ onHand: 10, reserved: 0 });
      await customer.post(`/me/orders/${id}/cancel`).expect(422);
      await expect(lifecycle.confirmPayment(id)).rejects.toThrow(PaymentRefusedError);
    });

    it('cancelado depois de pago devolve ao físico e marca o reembolso', async () => {
      const variant = await shop.newVariant();
      const customer = await shop.newCustomer();
      const { id } = await shop.order(customer, variant.id, 2);
      await lifecycle.confirmPayment(id);
      const canceled = (await shop.admin().post(`/admin/orders/${id}/cancel`).expect(200))
        .body as OrderBody;
      expect(canceled).toMatchObject({
        status: 'CANCELED',
        cancelReason: 'ADMIN',
        refundPending: true,
      });
      const stock = await shop.level(variant.id);
      expect(stock).toMatchObject({ onHand: 10, reserved: 0 });
      expect(stock.movements[0]).toMatchObject({ type: 'RETURN', delta: 2 });
      // Webhook repetido de um pedido já em reembolso: sem efeito.
      await lifecycle.confirmPayment(id);
      expect(await shop.level(variant.id)).toMatchObject({ onHand: 10 });
    });

    it('confirmações simultâneas do mesmo pagamento dão baixa uma vez só', async () => {
      const variant = await shop.newVariant();
      const { id } = await shop.order(await shop.newCustomer(), variant.id, 2);
      const results = await Promise.allSettled([
        lifecycle.confirmPayment(id),
        lifecycle.confirmPayment(id),
        lifecycle.confirmPayment(id),
      ]);
      // Webhook repetido não é erro: só não tem efeito.
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
      expect(await shop.level(variant.id)).toMatchObject({ onHand: 8 });
      const changes = await prisma.orderStatusChange.count({ where: { orderId: id } });
      expect(changes).toBe(2);
    });

    it('sem físico para um dos itens, recusa o pagamento e desfaz a baixa dos outros', async () => {
      const [ok, short] = [await shop.newVariant(), await shop.newVariant()];
      const customer = await shop.newCustomer();
      await customer.cart(ok.id, 2);
      await customer.cart(short.id, 2);
      const { id } = (await customer.place(4000 + 1990).expect(201)).body as OrderBody;
      await shop
        .admin()
        .post(`/admin/inventory/${short.id}/movements`, {
          type: 'ADJUSTMENT',
          quantity: -9,
          reason: 'avaria',
        })
        .expect(201);

      await expect(lifecycle.confirmPayment(id)).rejects.toThrow(PaymentRefusedError);
      expect(await shop.level(ok.id)).toMatchObject({ onHand: 10, reserved: 2 });
      expect((await customer.get(`/me/orders/${id}`).expect(200)).body).toMatchObject({
        status: 'PENDING',
        paidAt: null,
      });
    });

    it('cancelar e enviar ao mesmo tempo: só um vale', async () => {
      const variant = await shop.newVariant();
      const customer = await shop.newCustomer();
      const { id } = await shop.order(customer, variant.id, 2);
      await lifecycle.confirmPayment(id);
      const statuses = await Promise.all([
        customer.post(`/me/orders/${id}/cancel`).then((r) => r.status),
        shop
          .admin()
          .post(`/admin/orders/${id}/ship`)
          .then((r) => r.status),
      ]);
      expect(statuses.sort()).toEqual([200, 422]);
      const { status } = (await customer.get(`/me/orders/${id}`)).body as OrderBody;
      expect((await shop.level(variant.id)).onHand).toBe(status === 'CANCELED' ? 10 : 8);
    });
  });

  describe('vencimento', () => {
    it('passado o prazo, recusa o pagamento e cancela uma vez só', async () => {
      const variant = await shop.newVariant();
      const customer = await shop.newCustomer();
      const { id } = await shop.order(customer, variant.id, 2);
      await shop.expire(id);
      expect(await shop.level(variant.id)).toMatchObject({ available: 10 });
      await expect(lifecycle.confirmPayment(id)).rejects.toThrow('prazo de pagamento');

      const counts = await Promise.all([lifecycle.cancelExpired(), lifecycle.cancelExpired()]);
      expect(counts[0] + counts[1]).toBe(1);
      // O caso comum do pagamento atrasado: o job já cancelou.
      await expect(lifecycle.confirmPayment(id)).rejects.toThrow(PaymentRefusedError);
      expect((await customer.get(`/me/orders/${id}`).expect(200)).body).toMatchObject({
        status: 'CANCELED',
        cancelReason: 'EXPIRED',
        refundPending: false,
        history: [{ status: 'PENDING' }, { status: 'CANCELED' }],
      });
      expect(await shop.level(variant.id)).toMatchObject({ onHand: 10, reserved: 0 });
    });

    it('não toca em pedido no prazo nem em pedido pago', async () => {
      const variant = await shop.newVariant();
      const customer = await shop.newCustomer();
      const pending = await shop.order(customer, variant.id, 1);
      const paid = await shop.order(customer, variant.id, 1);
      await lifecycle.confirmPayment(paid.id);
      await shop.expire(paid.id);
      expect(await lifecycle.cancelExpired()).toBe(0);
      expect((await customer.get(`/me/orders/${pending.id}`)).body).toMatchObject({
        status: 'PENDING',
      });
    });
  });

  describe('acesso', () => {
    it('pedido de outro cliente é 404 para ver e cancelar, e não aparece na lista', async () => {
      const variant = await shop.newVariant();
      const [a, b] = [await shop.newCustomer(), await shop.newCustomer()];
      const { id } = await shop.order(a, variant.id, 1);
      await b.get(`/me/orders/${id}`).expect(404);
      await b.post(`/me/orders/${id}/cancel`).expect(404);
      expect((await b.get('/me/orders').expect(200)).body).toMatchObject({ items: [] });
      expect((await a.get(`/me/orders/${id}`)).body).toMatchObject({ status: 'PENDING' });
    });

    it('rotas de admin: 401 sem login e 403 para cliente', async () => {
      const variant = await shop.newVariant();
      const customer = await shop.newCustomer();
      const { id } = await shop.order(customer, variant.id, 1);
      await shop.http().get('/admin/orders').expect(401);
      await customer.get('/admin/orders').expect(403);
      await customer.get(`/admin/orders/${id}`).expect(403);
      for (const action of ['ship', 'deliver', 'cancel']) {
        await customer.post(`/admin/orders/${id}/${action}`).expect(403);
      }
    });

    it('quem só lê pedidos não envia, não entrega e não cancela', async () => {
      const variant = await shop.newVariant();
      const customer = await shop.newCustomer();
      const { id } = await shop.order(customer, variant.id, 1);
      await lifecycle.confirmPayment(id);

      // Nenhum papel de hoje tem só leitura: o do cliente ganha orders:read durante o teste.
      const role = jest.replaceProperty(ROLE_PERMISSIONS, 'CUSTOMER', ['orders:read']);
      try {
        await customer.get(`/admin/orders/${id}`).expect(200);
        for (const action of ['ship', 'deliver', 'cancel']) {
          await customer.post(`/admin/orders/${id}/${action}`).expect(403);
        }
      } finally {
        role.restore();
      }
      expect((await customer.get(`/me/orders/${id}`)).body).toMatchObject({ status: 'PAID' });
    });

    it('listas paginam do mais novo ao mais antigo; a do admin filtra por status', async () => {
      const variant = await shop.newVariant();
      const customer = await shop.newCustomer();
      const ids = [];
      for (let i = 0; i < 3; i++) ids.unshift((await shop.order(customer, variant.id, 1)).id);

      type Page = { items: { id: string; status: string }[]; nextCursor: string | null };
      const first = (await customer.get('/me/orders?limit=2').expect(200)).body as Page;
      const second = (
        await customer.get(`/me/orders?limit=2&cursor=${first.nextCursor}`).expect(200)
      ).body as Page;
      expect([...first.items, ...second.items].map((o) => o.id)).toEqual(ids);
      expect(second.nextCursor).toBeNull();

      await customer.post(`/me/orders/${ids[0]}/cancel`).expect(200);
      const canceled = (
        await shop.admin().get('/admin/orders?status=CANCELED&limit=50').expect(200)
      ).body as Page;
      expect(canceled.items.map((o) => o.id)).toContain(ids[0]);
      expect(canceled.items.every((o) => o.status === 'CANCELED')).toBe(true);
      expect(JSON.stringify(canceled)).not.toContain('recipient');
      await shop.admin().get('/admin/orders?status=XYZ').expect(400);
    });
  });

  describe('garantias do banco', () => {
    it('frete, itens e sinal dos movimentos', async () => {
      const variant = await shop.newVariant();
      const { id } = await shop.order(await shop.newCustomer(), variant.id, 1);
      const itemKey = { orderId_variantId: { orderId: id, variantId: variant.id } };
      await expect(
        prisma.shippingRate.create({ data: { state: 'pe', priceCents: 1 } }),
      ).rejects.toThrow('shipping_rates_state_check');
      await expect(
        prisma.shippingRate.create({ data: { state: 'PE', priceCents: -1 } }),
      ).rejects.toThrow('shipping_rates_price_cents_check');
      await expect(
        prisma.orderItem.update({ where: itemKey, data: { quantity: 0 } }),
      ).rejects.toThrow('order_items_quantity_check');
      await expect(
        prisma.orderItem.update({ where: itemKey, data: { unitPriceCents: -1 } }),
      ).rejects.toThrow('order_items_unit_price_cents_check');
      const { userId: actorId } = await prisma.order.findUniqueOrThrow({ where: { id } });
      for (const [type, delta] of [
        ['SALE', 1],
        ['RETURN', -1],
      ] as const) {
        await expect(
          prisma.stockMovement.create({
            data: { variantId: variant.id, type, delta, onHandAfter: 1, reason: 'e2e', actorId },
          }),
        ).rejects.toThrow('stock_movements_delta_check');
      }
    });

    it('total, status e histórico', async () => {
      const variant = await shop.newVariant();
      const { id } = await shop.order(await shop.newCustomer(), variant.id, 1);
      await expect(prisma.order.update({ where: { id }, data: { totalCents: 1 } })).rejects.toThrow(
        'orders_amounts_check',
      );
      await expect(
        prisma.order.update({ where: { id }, data: { status: 'PAID' } }),
      ).rejects.toThrow('orders_paid_at_check');
      await expect(
        prisma.order.update({ where: { id }, data: { status: 'CANCELED' } }),
      ).rejects.toThrow('orders_cancel_reason_check');
      await expect(prisma.orderStatusChange.deleteMany({ where: { orderId: id } })).rejects.toThrow(
        'só de inclusão',
      );
    });
  });
});
