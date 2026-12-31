import {
  canTransition,
  chargeDeadline,
  nextExpiredCheck,
  nextOpenCheck,
  outcome,
  PAYMENT_STATUSES,
  retryDelayMs,
  type GatewayCharge,
  type RefundReason,
} from './payment';

const expected = { id: 'p1', amountCents: 3990 };
const charge = (change: Partial<GatewayCharge> = {}): GatewayCharge => ({
  id: 'ch_1',
  reference: 'p1',
  amountCents: 3990,
  currency: 'BRL',
  status: 'paid',
  paidAmountCents: 3990,
  pixCode: 'pix',
  ...change,
});

describe('cobrança', () => {
  it('só aceita as transições do ciclo', () => {
    const allowed = PAYMENT_STATUSES.flatMap((from) =>
      PAYMENT_STATUSES.filter((to) => canTransition(from, to)).map((to) => `${from}>${to}`),
    );
    expect(allowed).toEqual([
      'PENDING>PAID',
      'PENDING>EXPIRED',
      'PENDING>UNDER_REVIEW',
      'EXPIRED>PAID',
      'EXPIRED>UNDER_REVIEW',
      'REFUND_PENDING>REFUNDED',
    ]);
  });

  it('cada reembolso só sai do estado que o justifica', () => {
    const from = (reason?: RefundReason) =>
      PAYMENT_STATUSES.filter((status) => canTransition(status, 'REFUND_PENDING', reason));
    expect(from('PAYMENT_REFUSED')).toEqual(['PENDING', 'EXPIRED']);
    expect(from('ORDER_CANCELED')).toEqual(['PAID']);
    expect(from()).toEqual([]);
  });

  it('o Pix vence 1 minuto antes do pedido, e nesse instante já não pode ser criado', () => {
    const payUntil = new Date('2026-12-31T12:30:00Z');
    const deadline = new Date('2026-12-31T12:29:00Z');
    expect(chargeDeadline(payUntil, new Date(deadline.getTime() - 1))).toEqual(deadline);
    expect(() => chargeDeadline(payUntil, deadline)).toThrow('prazo');
    expect(() => chargeDeadline(null, deadline)).toThrow('não está aguardando pagamento');
  });

  it('segue o que o gateway diz quando a cobrança confere', () => {
    expect(outcome(expected, charge())).toBe('PAID');
    expect(outcome(expected, charge({ status: 'pending', paidAmountCents: null }))).toBeNull();
    expect(outcome(expected, charge({ status: 'expired', paidAmountCents: null }))).toBe('EXPIRED');
  });

  it.each<[string, Partial<GatewayCharge>]>([
    ['pagaram menos', { paidAmountCents: 3989 }],
    ['pagaram mais', { paidAmountCents: 3991 }],
    ['pago sem dizer quanto', { paidAmountCents: null }],
    ['cobrança de outro valor', { amountCents: 1, paidAmountCents: 1 }],
    ['referência de outra cobrança', { reference: 'p2' }],
    ['outra moeda', { currency: 'USD' }],
    ['devolvida sem termos pedido', { status: 'refunded' }],
  ])('manda para análise: %s', (_, change) => {
    expect(outcome(expected, charge(change))).toBe('UNDER_REVIEW');
  });

  it('a próxima consulta nunca pula o vencimento do Pix nem o do pedido', () => {
    const expiry = new Date('2026-12-31T12:29:00Z');
    const seconds = (fromExpiry: number, delay: number) => {
      const now = new Date(expiry.getTime() + fromExpiry * 1000);
      return (nextOpenCheck(expiry, now, delay * 1000).getTime() - now.getTime()) / 1000;
    };
    expect(seconds(-600, 120)).toBe(120); // longe do prazo
    expect(seconds(-600, 30)).toBe(30); // primeira falha
    expect(seconds(-600, 3600)).toBe(120); // muitas falhas
    expect(seconds(-20, 120)).toBe(20); // para no vencimento do Pix
    expect(seconds(0, 120)).toBe(10); // o minuto até o vencimento do pedido
    expect(seconds(59, 3600)).toBe(10);
    expect(seconds(60, 3600)).toBe(3600); // depois dele, espera normal
  });

  it('vencida, é consultada até o pedido vencer, uma vez 1 h depois, e só', () => {
    const expiry = new Date('2026-12-31T12:29:00Z');
    const after = (ms: number) => new Date(expiry.getTime() + ms);
    expect(nextExpiredCheck(expiry, expiry)).toEqual(after(10_000));
    expect(nextExpiredCheck(expiry, after(59_999))).toEqual(after(69_999));
    expect(nextExpiredCheck(expiry, after(60_000))).toEqual(after(3_600_000));
    expect(nextExpiredCheck(expiry, after(3_599_999))).toEqual(after(3_600_000));
    expect(nextExpiredCheck(expiry, after(3_600_000))).toBeNull();
  });

  it('espera cada vez mais entre as falhas, até 1 hora', () => {
    expect([0, 1, 2, 7, 1000].map(retryDelayMs)).toEqual([
      30_000, 60_000, 120_000, 3_600_000, 3_600_000,
    ]);
  });
});
