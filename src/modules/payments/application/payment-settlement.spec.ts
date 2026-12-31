import type { OrderLifecycle } from '../../orders/application/order-lifecycle';
import { PaymentRefusedError } from '../../orders/orders.module';
import type { GatewayCharge } from '../domain/payment';
import type { ChargeRegistration } from './charge-registration';
import { PaymentSettlement } from './payment-settlement';
import {
  PaymentGatewayError,
  type Payment,
  type PaymentGateway,
  type PaymentRepository,
} from './ports';

const START = new Date('2026-12-31T12:00:00Z');

function payment(id: string, change: Partial<Payment> = {}): Payment {
  return {
    id,
    orderId: `pedido-${id}`,
    status: 'PENDING',
    amountCents: 3990,
    gatewayChargeId: `ch_${id}`,
    pixCode: 'pix',
    expiresAt: new Date(START.getTime() + 60_000),
    paidAt: null,
    refundReason: null,
    refundedAt: null,
    nextCheckAt: START,
    attempts: 0,
    createdAt: START,
    ...change,
  };
}

const charge = (id: string, status: GatewayCharge['status']): GatewayCharge => ({
  id: `ch_${id}`,
  reference: id,
  amountCents: 3990,
  currency: 'BRL',
  status,
  paidAmountCents: status === 'pending' ? null : 3990,
  pixCode: 'pix',
});

/** Repositório em memória; `now` anda só quando o teste manda. */
function setup(rows: Payment[], gateway: Partial<PaymentGateway>, orders: object = {}) {
  const table = new Map(rows.map((row) => [row.id, row]));
  const time = { now: START.getTime() };
  const find = (id: string) => Promise.resolve({ ...table.get(id)! });
  const change = (id: string, data: Partial<Payment>) => {
    table.set(id, { ...table.get(id)!, ...data });
    return Promise.resolve();
  };
  const repository: Partial<PaymentRepository> = {
    find,
    lock: find,
    update: change,
    reschedule: ({ id }, next) => change(id, next),
    findDue: () => Promise.resolve(rows.map((row) => row.id)),
    findPaidOfCanceledOrders: () => Promise.resolve([]),
  };
  const settlement = new PaymentSettlement(
    repository as PaymentRepository,
    gateway as PaymentGateway,
    { run: (work) => work() },
    { now: () => new Date(time.now) },
    {} as ChargeRegistration,
    orders as OrderLifecycle,
  );
  return { settlement, table, time, change };
}

describe('PaymentSettlement', () => {
  it('a recusa atrasada não devolve o que outra rodada confirmou nesse meio-tempo', async () => {
    const context = setup(
      [payment('a')],
      { getCharge: () => Promise.resolve(charge('a', 'paid')) },
      {
        // A primeira transação é desfeita e, antes da segunda, a outra rodada confirma.
        confirmPayment: async () => {
          await context.change('a', { status: 'PAID', paidAt: START, nextCheckAt: null });
          throw new PaymentRefusedError('sem estoque');
        },
      },
    );
    await context.settlement.run();
    expect(context.table.get('a')).toMatchObject({ status: 'PAID', refundReason: null });
  });

  it('com o gateway lento, para no teto da rodada e deixa o resto para a próxima', async () => {
    const asked: string[] = [];
    const { settlement, time } = setup([payment('a'), payment('b'), payment('c')], {
      getCharge: (id) => {
        asked.push(id);
        time.now += 15_000;
        return Promise.resolve(charge(id.slice(3), 'pending'));
      },
    });
    expect(await settlement.run()).toBe(2);
    expect(asked).toEqual(['ch_a', 'ch_b']);
  });

  it('reembolso feito com a resposta perdida: consulta antes, mesmo com a chave esquecida', async () => {
    let refunded = false;
    const refund = jest.fn(() => {
      // A chave não vale mais: o segundo pedido seria recusado, e para sempre.
      const outage = !refunded;
      refunded = true;
      return Promise.reject(new PaymentGatewayError(outage));
    });
    const { settlement, table } = setup(
      [
        payment('a', {
          status: 'REFUND_PENDING',
          paidAt: START,
          refundReason: 'PAYMENT_REFUSED',
        }),
      ],
      { refund, getCharge: () => Promise.resolve(charge('a', refunded ? 'refunded' : 'paid')) },
    );
    await expect(settlement.run()).rejects.toThrow('1 cobranças');
    await settlement.run();
    expect(table.get('a')).toMatchObject({ status: 'REFUNDED', nextCheckAt: null });
    expect(refund).toHaveBeenCalledTimes(1);
  });
});
