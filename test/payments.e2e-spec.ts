import { createHmac, randomUUID } from 'node:crypto';
import { GatewaySimulator, type SimulatorOptions } from '../src/gateway-simulator/simulator';
import { OrderLifecycle } from '../src/modules/orders/application/order-lifecycle';
import { PAYMENT_LIMIT } from '../src/modules/payments/application/order-payment';
import { PaymentSettlement } from '../src/modules/payments/application/payment-settlement';
import {
  PAYMENT_GATEWAY,
  PAYMENT_REPOSITORY,
  type PaymentGateway,
  type PaymentRepository,
} from '../src/modules/payments/application/ports';
import { PrismaService } from '../src/shared/database/prisma.service';
import { openShop, type Customer, type OrderBody, type Shop } from './support/shop';
import { GATEWAY_API_KEY, startTestApp, WEBHOOK_SECRET, type TestApp } from './support/test-app';

interface PaymentBody {
  status: string;
  amountCents: number;
  pixCode: string | null;
  expiresAt: string;
  paidAt: string | null;
  refundedAt: string | null;
}

describe('Pagamentos (e2e, gateway simulado por HTTP)', () => {
  let ctx: TestApp;
  let shop: Shop;
  let prisma: PrismaService;
  let settlement: PaymentSettlement;
  let gateway: GatewaySimulator;
  const options: SimulatorOptions = {
    apiKey: GATEWAY_API_KEY,
    webhookSecret: WEBHOOK_SECRET,
    webhookUrl: '',
    webhookRetryMs: [0, 50],
  };

  beforeAll(async () => {
    gateway = new GatewaySimulator(options);
    ctx = await startTestApp({ gatewayUrl: await gateway.listen() });
    // O gateway chama a API de volta: ela precisa estar mesmo numa porta.
    await ctx.app.listen(0, '127.0.0.1');
    options.webhookUrl = `${await ctx.app.getUrl()}/webhooks/payments`;
    prisma = ctx.app.get(PrismaService);
    settlement = ctx.app.get(PaymentSettlement);
    shop = await openShop(ctx);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    gateway.setFaults({});
    // O que um teste deixou em aberto não entra na rodada do seguinte.
    await gateway.settled();
    await prisma.payment.updateMany({ data: { nextCheckAt: null } });
  });

  afterAll(async () => {
    await gateway?.close();
    await ctx?.close();
  });

  const start = async (customer: Customer, orderId: string) =>
    (await customer.post(`/me/orders/${orderId}/payment`).expect(200)).body as PaymentBody;
  const paymentOf = async (customer: Customer, orderId: string) =>
    (await customer.get(`/me/orders/${orderId}/payment`).expect(200)).body as PaymentBody;
  const orderOf = async (customer: Customer, orderId: string) =>
    (await customer.get(`/me/orders/${orderId}`).expect(200)).body as OrderBody;
  const row = (orderId: string) => prisma.payment.findUniqueOrThrow({ where: { orderId } });
  const remote = async (orderId: string) =>
    gateway.charge((await row(orderId)).gatewayChargeId as string)!;
  /** O cliente paga e o aviso chega à API. */
  const pay = async (
    pixCode: string | null,
    extra: { amountCents?: number; late?: boolean } = {},
  ) => {
    const result = gateway.pay({ pixCode: pixCode as string, ...extra });
    if (typeof result === 'string') throw new Error(result);
    await gateway.settled();
  };
  /** Passa o tempo até a próxima consulta de conciliação. */
  const makeDue = (orderId: string) =>
    prisma.payment.update({ where: { orderId }, data: { nextCheckAt: new Date(0) } });
  /** Pedido de 2 unidades (R$ 39,90) com o Pix criado. */
  const checkout = async (stock = 10) => {
    const variant = await shop.newVariant(stock);
    const customer = await shop.newCustomer();
    const { id } = await shop.order(customer, variant.id, 2);
    const payment = await start(customer, id);
    return { variant, customer, id, payment };
  };
  /** Vence o pedido e a cobrança, aqui e no gateway. */
  const expire = async (orderId: string, agoMs = 1000) => {
    await shop.expire(orderId);
    const past = new Date(Date.now() - agoMs);
    await prisma.payment.update({ where: { orderId }, data: { expiresAt: past } });
    (await remote(orderId)).expiresAt = past.toISOString();
  };
  const webhook = (body: string, headers: Record<string, string>) =>
    shop
      .http()
      .post('/webhooks/payments')
      .set({ 'content-type': 'application/json', ...headers })
      .send(body);
  const signed = (
    body: string,
    {
      id = `evt_${randomUUID()}`,
      at = Math.floor(Date.now() / 1000),
      secret = WEBHOOK_SECRET,
    } = {},
  ) => ({
    'webhook-id': id,
    'webhook-timestamp': String(at),
    'webhook-signature': `v1,${createHmac('sha256', secret).update(`${id}.${at}.${body}`).digest('base64')}`,
  });

  describe('do Pix ao pedido pago', () => {
    it('cobra o total do pedido e, com o aviso repetido, confirma e dá baixa uma vez só', async () => {
      const { variant, customer, id, payment } = await checkout();
      expect(payment).toMatchObject({ status: 'PENDING', amountCents: 3990, paidAt: null });
      const { payUntil } = await orderOf(customer, id);
      expect(Date.parse(payUntil!) - Date.parse(payment.expiresAt)).toBe(60_000);

      gateway.setFaults({ webhookCopies: 3 });
      await pay(payment.pixCode);
      expect(await prisma.paymentEvent.count({ where: { paymentId: (await row(id)).id } })).toBe(1);

      await Promise.all([settlement.run(), settlement.run(), settlement.run()]);
      expect(await paymentOf(customer, id)).toMatchObject({ status: 'PAID', pixCode: null });
      expect(await orderOf(customer, id)).toMatchObject({ status: 'PAID', refundPending: false });
      const level = await shop.level(variant.id);
      expect(level).toMatchObject({ onHand: 8, reserved: 0 });
      expect(level.movements.filter((m) => m.type === 'SALE')).toHaveLength(1);
      await customer.post(`/me/orders/${id}/payment`).expect(422);
    });

    it('pedidos simultâneos do Pix devolvem a mesma cobrança', async () => {
      const variant = await shop.newVariant();
      const customer = await shop.newCustomer();
      const { id } = await shop.order(customer, variant.id, 2);
      const codes = await Promise.all(
        Array.from({ length: 8 }, async () => (await start(customer, id)).pixCode),
      );
      expect(new Set(codes).size).toBe(1);
      expect(codes[0]).toMatch(/^PIX-/);
      expect(gateway.countOf((await row(id)).id)).toBe(1);
    });

    it('com o aviso perdido, a conciliação confirma', async () => {
      const { customer, id, payment } = await checkout();
      gateway.setFaults({ webhookCopies: 0 });
      await pay(payment.pixCode);
      await settlement.run();
      expect((await paymentOf(customer, id)).status).toBe('PENDING');

      await makeDue(id);
      await settlement.run();
      expect((await orderOf(customer, id)).status).toBe('PAID');
    });

    it('Pix criado no fim do prazo: a primeira consulta já é no vencimento', async () => {
      const variant = await shop.newVariant();
      const customer = await shop.newCustomer();
      const { id } = await shop.order(customer, variant.id, 1);
      await prisma.order.update({
        where: { id },
        data: { expiresAt: new Date(Date.now() + 120_000) },
      });
      await start(customer, id);
      const { nextCheckAt, expiresAt } = await row(id);
      expect(nextCheckAt).toEqual(expiresAt);
    });

    it('sem pagamento, continua esperando; vencida, encerra', async () => {
      const { customer, id } = await checkout();
      await makeDue(id);
      await settlement.run();
      const waiting = await row(id);
      expect(waiting.status).toBe('PENDING');
      expect(waiting.nextCheckAt!.getTime()).toBeGreaterThan(Date.now() + 60_000);

      await expire(id, 61_000);
      await makeDue(id);
      await settlement.run();
      const expired = await row(id);
      expect(expired.status).toBe('EXPIRED');
      expect(expired.nextCheckAt!.getTime()).toBeGreaterThan(Date.now() + 50 * 60_000);
      expect((await paymentOf(customer, id)).pixCode).toBeNull();

      // Outro aviso antes da hora não cancela a última consulta.
      const { id: reference, gatewayChargeId: chargeId } = expired;
      const body = JSON.stringify({ type: 'charge.expired', data: { chargeId, reference } });
      await webhook(body, signed(body)).expect(200);
      await settlement.run();
      expect((await row(id)).nextCheckAt).toEqual(expired.nextCheckAt);

      await expire(id, 61 * 60_000);
      await makeDue(id);
      await settlement.run();
      expect(await row(id)).toMatchObject({ status: 'EXPIRED', nextCheckAt: null });
    });
  });

  describe('acesso', () => {
    it('exige login, e o pedido de outro cliente é 404', async () => {
      const { id } = await checkout();
      const other = await shop.newCustomer();
      await shop.http().post(`/me/orders/${id}/payment`).expect(401);
      await shop.http().get(`/me/orders/${id}/payment`).expect(401);
      await other.post(`/me/orders/${id}/payment`).expect(404);
      await other.get(`/me/orders/${id}/payment`).expect(404);
      await other.get('/me/orders/nao-e-uuid/payment').expect(400);
    });

    it('sem cobrança é 404; pedido cancelado ou no fim do prazo não gera cobrança', async () => {
      const variant = await shop.newVariant();
      const customer = await shop.newCustomer();
      const [canceled, late] = [
        await shop.order(customer, variant.id, 1),
        await shop.order(customer, variant.id, 1),
      ];
      await customer.get(`/me/orders/${canceled.id}/payment`).expect(404);
      await customer.post(`/me/orders/${canceled.id}/cancel`).expect(200);
      await customer.post(`/me/orders/${canceled.id}/payment`).expect(422);
      await prisma.order.update({
        where: { id: late.id },
        data: { expiresAt: new Date(Date.now() + 59_000) },
      });
      await customer.post(`/me/orders/${late.id}/payment`).expect(422);
      expect(
        await prisma.payment.count({ where: { orderId: { in: [canceled.id, late.id] } } }),
      ).toBe(0);
    });

    it('a lista é só da equipe e não traz o código Pix', async () => {
      const { customer, payment } = await checkout();
      await shop.http().get('/admin/payments').expect(401);
      await customer.get('/admin/payments').expect(403);
      await shop.admin().get('/admin/payments?status=INVENTADO').expect(400);
      const page = await shop.admin().get('/admin/payments?status=PENDING&limit=1').expect(200);
      expect(page.body.items).toHaveLength(1);
      expect(page.body.nextCursor).toBe(page.body.items[0].id);
      expect(JSON.stringify(page.body)).not.toContain(payment.pixCode);
    });

    it('limita as tentativas por cliente', async () => {
      const { customer, id } = await checkout();
      for (let i = 1; i < PAYMENT_LIMIT.max; i++) await start(customer, id);
      const res = await customer.post(`/me/orders/${id}/payment`).expect(429);
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    });
  });

  describe('webhook', () => {
    const bodyFor = (reference: string, chargeId = 'ch_falso') =>
      JSON.stringify({ type: 'charge.paid', data: { chargeId, reference } });

    it('recusa assinatura falsa, corpo trocado e horário velho, sem gravar nada', async () => {
      const { id } = await checkout();
      const before = await prisma.paymentEvent.count();
      const body = bodyFor((await row(id)).id);
      const old = Math.floor(Date.now() / 1000) - 6 * 60;
      await webhook(body, {}).expect(401);
      await webhook(body, signed(body, { secret: 'x'.repeat(64) })).expect(401);
      await webhook(`${body} `, signed(body)).expect(401);
      await webhook(body, signed(body, { at: old })).expect(401);
      // Sem assinatura válida, nem o JSON quebrado é interpretado.
      await webhook('{', {}).expect(401);
      expect(await prisma.paymentEvent.count()).toBe(before);
    });

    it('assinado, mas fora do formato, é 400; referência desconhecida é 200 sem efeito', async () => {
      for (const body of ['{', '{}', bodyFor('nao-e-uuid')]) {
        await webhook(body, signed(body)).expect(400);
      }
      const body = bodyFor(randomUUID());
      await webhook(body, signed(body)).expect(200);
    });

    it('um token de acesso vencido no header não derruba o aviso', async () => {
      const body = bodyFor(randomUUID());
      await webhook(body, { ...signed(body), authorization: 'Bearer vencido' }).expect(200);
    });

    it('o aviso sozinho não paga: sem dinheiro no gateway, o pedido segue pendente', async () => {
      const { customer, id } = await checkout();
      const { id: reference, gatewayChargeId } = await row(id);
      const body = bodyFor(reference, gatewayChargeId!);
      await webhook(body, signed(body)).expect(200);
      await settlement.run();
      expect((await orderOf(customer, id)).status).toBe('PENDING');
    });

    it('valor pago diferente vai para análise: nem confirma, nem devolve', async () => {
      const { customer, id, payment } = await checkout();
      await pay(payment.pixCode, { amountCents: 1 });
      await settlement.run();
      await settlement.run();
      expect((await paymentOf(customer, id)).status).toBe('UNDER_REVIEW');
      expect((await orderOf(customer, id)).status).toBe('PENDING');
      expect((await remote(id)).status).toBe('paid');
      const page = await shop.admin().get('/admin/payments?status=UNDER_REVIEW').expect(200);
      expect(page.body.items.map((p: { orderId: string }) => p.orderId)).toContain(id);
    });

    it('aviso que chega durante a consulta que viu a cobrança vencida não se perde', async () => {
      const { customer, id, payment } = await checkout();
      await expire(id);
      await makeDue(id);
      const http = ctx.app.get<PaymentGateway>(PAYMENT_GATEWAY);
      const real = http.getCharge.bind(http);
      jest.spyOn(http, 'getCharge').mockImplementationOnce(async (chargeId) => {
        const seen = await real(chargeId);
        await pay(payment.pixCode, { late: true });
        return seen;
      });
      await settlement.run();
      expect((await row(id)).status).toBe('EXPIRED');
      await settlement.run();
      await settlement.run();
      expect((await paymentOf(customer, id)).status).toBe('REFUNDED');
    });
  });

  describe('reembolso', () => {
    it('pedido pago e cancelado: devolve o valor e o estoque, uma vez só', async () => {
      const { variant, customer, id, payment } = await checkout();
      await pay(payment.pixCode);
      await settlement.run();
      await customer.post(`/me/orders/${id}/cancel`).expect(200);
      expect((await orderOf(customer, id)).refundPending).toBe(true);

      await Promise.all([settlement.run(), settlement.run(), settlement.run()]);
      await settlement.run();
      expect(await remote(id)).toMatchObject({ status: 'refunded' });
      expect((await paymentOf(customer, id)).status).toBe('REFUNDED');
      const order = await orderOf(customer, id);
      expect(order).toMatchObject({ status: 'CANCELED', refundPending: false });
      expect(order.refundedAt).not.toBeNull();
      expect(await shop.level(variant.id)).toMatchObject({ onHand: 10, reserved: 0 });
    });

    it('pago depois do prazo: o pedido não é atendido e o dinheiro volta', async () => {
      const { variant, customer, id, payment } = await checkout();
      await expire(id);
      await ctx.app.get(OrderLifecycle).cancelExpired();
      await pay(payment.pixCode, { late: true });
      await settlement.run();
      await settlement.run();
      expect(await paymentOf(customer, id)).toMatchObject({ status: 'REFUNDED' });
      expect((await remote(id)).status).toBe('refunded');
      expect(await orderOf(customer, id)).toMatchObject({ status: 'CANCELED', paidAt: null });
      expect(await shop.level(variant.id)).toMatchObject({ onHand: 10, reserved: 0 });
    });

    it('pago depois de vencido, com o aviso perdido: a última consulta acha e devolve', async () => {
      const { customer, id, payment } = await checkout();
      await expire(id);
      await makeDue(id);
      await settlement.run();
      gateway.setFaults({ webhookCopies: 0 });
      await pay(payment.pixCode, { late: true });
      expect((await row(id)).nextCheckAt).not.toBeNull();
      await makeDue(id);
      await settlement.run();
      await settlement.run();
      expect((await paymentOf(customer, id)).status).toBe('REFUNDED');
    });

    it('pago sem estoque para um item: desfaz a baixa do outro e devolve o dinheiro', async () => {
      const [ok, short] = [await shop.newVariant(), await shop.newVariant()];
      const customer = await shop.newCustomer();
      await customer.cart(ok.id, 2);
      await customer.cart(short.id, 2);
      const { id } = (await customer.place(4000 + 1990).expect(201)).body as OrderBody;
      const { pixCode } = await start(customer, id);
      await shop
        .admin()
        .post(`/admin/inventory/${short.id}/movements`, {
          type: 'ADJUSTMENT',
          quantity: -9,
          reason: 'avaria',
        })
        .expect(201);
      await pay(pixCode);
      await settlement.run();
      await settlement.run();
      expect((await paymentOf(customer, id)).status).toBe('REFUNDED');
      expect(await shop.level(ok.id)).toMatchObject({ onHand: 10 });
    });

    it('pagar e cancelar ao mesmo tempo sempre termina com o dinheiro e o estoque de volta', async () => {
      for (let i = 0; i < 5; i++) {
        const { variant, customer, id, payment } = await checkout();
        await pay(payment.pixCode);
        const [, cancel] = await Promise.all([
          settlement.run(),
          customer.post(`/me/orders/${id}/cancel`),
        ]);
        expect(cancel.status).toBe(200);
        await settlement.run();
        await settlement.run();
        expect((await paymentOf(customer, id)).status).toBe('REFUNDED');
        expect((await orderOf(customer, id)).refundPending).toBe(false);
        expect(await shop.level(variant.id)).toMatchObject({ onHand: 10, reserved: 0 });
      }
    });

    it('com a resposta do reembolso perdida, tenta de novo sem devolver duas vezes', async () => {
      const { customer, id, payment } = await checkout();
      await pay(payment.pixCode);
      await settlement.run();
      await customer.post(`/me/orders/${id}/cancel`).expect(200);
      gateway.setFaults({ loseNextResponses: 1 });
      await expect(settlement.run()).rejects.toThrow('não atualizadas');
      // Devolvido lá, ainda pendente aqui.
      expect((await remote(id)).status).toBe('refunded');
      expect(await row(id)).toMatchObject({ status: 'REFUND_PENDING' });
      await gateway.settled();
      await makeDue(id);
      await settlement.run();
      expect((await paymentOf(customer, id)).status).toBe('REFUNDED');
    });
  });

  describe('gateway com problema', () => {
    it('fora do ar na criação: 503 e, na nova tentativa, uma cobrança só', async () => {
      const variant = await shop.newVariant();
      const customer = await shop.newCustomer();
      const { id } = await shop.order(customer, variant.id, 2);
      gateway.setFaults({ loseNextResponses: 1 });
      const failed = await customer.post(`/me/orders/${id}/payment`).expect(503);
      expect(failed.body.message).toMatch(/tente de novo/);
      expect((await paymentOf(customer, id)).pixCode).toBeNull();

      const { pixCode } = await start(customer, id);
      expect(gateway.countOf((await row(id)).id)).toBe(1);
      await pay(pixCode);
      await settlement.run();
      expect((await orderOf(customer, id)).status).toBe('PAID');
    });

    it('fora do ar na conciliação: para na primeira, espera mais e a outra fica para depois', async () => {
      const [first, second] = [await checkout(), await checkout()];
      await makeDue(first.id);
      await prisma.payment.update({
        where: { orderId: second.id },
        data: { nextCheckAt: new Date(1) },
      });
      gateway.setFaults({ failNext: 1 });
      await expect(settlement.run()).rejects.toThrow('1 cobranças não atualizadas');
      const failed = await row(first.id);
      expect(failed.attempts).toBe(1);
      expect(failed.nextCheckAt!.getTime()).toBeGreaterThan(Date.now() + 20_000);
      expect(await row(second.id)).toMatchObject({ attempts: 0, nextCheckAt: new Date(1) });
    });

    it('não mostra um código que cobra outro valor', async () => {
      const variant = await shop.newVariant();
      const customer = await shop.newCustomer();
      const { id } = await shop.order(customer, variant.id, 2);
      const http = ctx.app.get<PaymentGateway>(PAYMENT_GATEWAY);
      const real = http.createCharge.bind(http);
      jest
        .spyOn(http, 'createCharge')
        .mockImplementationOnce(async (input) => ({ ...(await real(input)), amountCents: 9999 }));
      await customer.post(`/me/orders/${id}/payment`).expect(503);
      expect((await row(id)).pixCode).toBeNull();
    });
  });

  it('espera quem já está mudando a cobrança e não desfaz o que ele gravou', async () => {
    const { id, payment } = await checkout();
    await pay(payment.pixCode);
    let running: Promise<unknown> = Promise.resolve();
    await prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { orderId: id },
        data: { status: 'REFUND_PENDING', paidAt: new Date(), refundReason: 'PAYMENT_REFUSED' },
      });
      // Esta rodada ainda lê PENDING e fica presa na linha até o commit.
      running = settlement.run();
      for (let waiting = 0; waiting === 0;) {
        const [{ count }] = await prisma.$queryRaw<{ count: bigint }[]>`
          SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock'`;
        waiting = Number(count);
      }
    });
    await running;
    expect(await row(id)).toMatchObject({ status: 'REFUND_PENDING' });
    expect((await prisma.order.findUniqueOrThrow({ where: { id } })).status).toBe('PENDING');
  });

  it('se a confirmação do pedido falha, a cobrança não fica paga pela metade', async () => {
    const { customer, id, payment } = await checkout();
    await pay(payment.pixCode);
    jest
      .spyOn(ctx.app.get(OrderLifecycle), 'confirmPayment')
      .mockRejectedValueOnce(new Error('queda no meio'));
    await expect(settlement.run()).rejects.toThrow('não atualizadas');
    expect(await row(id)).toMatchObject({ status: 'PENDING', paidAt: null });
    await makeDue(id);
    await settlement.run();
    expect((await orderOf(customer, id)).status).toBe('PAID');
  });

  it('o banco recusa cobrança incoerente e o segundo pagamento do mesmo pedido', async () => {
    const { id } = await checkout();
    const update = (data: object) => prisma.payment.update({ where: { orderId: id }, data });
    await expect(update({ amountCents: 0 })).rejects.toThrow('payments_amount_cents_check');
    await expect(update({ status: 'PAID' })).rejects.toThrow('payments_paid_at_check');
    await expect(update({ refundReason: 'ORDER_CANCELED' })).rejects.toThrow(
      'payments_refund_reason_check',
    );
    await expect(update({ refundedAt: new Date() })).rejects.toThrow('payments_refunded_at_check');
    await expect(
      prisma.order.update({ where: { id }, data: { refundedAt: new Date() } }),
    ).rejects.toThrow('orders_refunded_at_check');

    const before = await row(id);
    await ctx.app.get<PaymentRepository>(PAYMENT_REPOSITORY).insertOnce({
      orderId: id,
      amountCents: 1,
      expiresAt: new Date(),
      nextCheckAt: new Date(),
    });
    expect(await row(id)).toEqual(before);
  });
});
