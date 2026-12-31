import {
  acceptsPayment,
  assertRoomForOrder,
  assertTransition,
  assertWithinDeadline,
  MAX_PENDING_ORDERS,
  ORDER_STATUSES,
  PaymentRefusedError,
  paymentDeadline,
  refundPending,
} from './order';

describe('pedido', () => {
  it('só aceita as transições do ciclo', () => {
    const allowed = ORDER_STATUSES.flatMap((from) =>
      ORDER_STATUSES.filter((to) => {
        try {
          assertTransition(from, to);
          return true;
        } catch {
          return false;
        }
      }).map((to) => `${from}>${to}`),
    );
    expect(allowed).toEqual([
      'PENDING>PAID',
      'PENDING>CANCELED',
      'PAID>SHIPPED',
      'PAID>CANCELED',
      'SHIPPED>DELIVERED',
    ]);
  });

  it('dá 30 minutos para pagar, e no instante do prazo já não aceita', () => {
    const now = new Date('2026-12-30T12:00:00Z');
    const deadline = paymentDeadline(now);
    expect(deadline).toEqual(new Date('2026-12-30T12:30:00Z'));
    expect(() => assertWithinDeadline(deadline, new Date(deadline.getTime() - 1))).not.toThrow();
    expect(() => assertWithinDeadline(deadline, deadline)).toThrow(PaymentRefusedError);
  });

  it('limita os pedidos aguardando pagamento', () => {
    expect(() => assertRoomForOrder(MAX_PENDING_ORDERS - 1)).not.toThrow();
    expect(() => assertRoomForOrder(MAX_PENDING_ORDERS)).toThrow('aguardando pagamento');
  });

  it('pagamento: aceita no prazo, ignora o repetido e recusa o de pedido cancelado', () => {
    const now = new Date('2026-12-30T12:00:00Z');
    const expiresAt = paymentDeadline(now);
    expect(acceptsPayment({ status: 'PENDING', paidAt: null, expiresAt }, now)).toBe(true);
    for (const status of ['PAID', 'SHIPPED', 'DELIVERED', 'CANCELED'] as const) {
      expect(acceptsPayment({ status, paidAt: now, expiresAt }, now)).toBe(false);
    }
    expect(() => acceptsPayment({ status: 'CANCELED', paidAt: null, expiresAt }, now)).toThrow(
      PaymentRefusedError,
    );
  });

  it('reembolso só fica pendente em pedido pago e cancelado', () => {
    const paidAt = new Date();
    const refundedAt = null;
    expect(refundPending({ status: 'CANCELED', paidAt, refundedAt })).toBe(true);
    expect(refundPending({ status: 'CANCELED', paidAt: null, refundedAt })).toBe(false);
    expect(refundPending({ status: 'PAID', paidAt, refundedAt })).toBe(false);
    expect(refundPending({ status: 'CANCELED', paidAt, refundedAt: paidAt })).toBe(false);
  });
});
