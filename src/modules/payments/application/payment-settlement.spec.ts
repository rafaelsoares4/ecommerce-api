import { Logger } from '@nestjs/common';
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

  it('paga no fim do prazo e com o aviso perdido: é vista no vencimento, antes do pedido vencer', async () => {
    let status: GatewayCharge['status'] = 'pending';
    const confirmPayment = jest.fn(() => Promise.resolve());
    const { settlement, table, time } = setup(
      [payment('a')],
      { getCharge: () => Promise.resolve(charge('a', status)) },
      { confirmPayment },
    );
    await settlement.run();
    const { nextCheckAt, expiresAt } = table.get('a')!;
    expect(nextCheckAt).toEqual(expiresAt);

    status = 'paid';
    time.now = nextCheckAt!.getTime();
    await settlement.run();
    expect(table.get('a')!.status).toBe('PAID');
    expect(confirmPayment).toHaveBeenCalledWith('pedido-a');
  });

  it('depois de várias falhas, a espera também para no vencimento', async () => {
    const { settlement, table } = setup([payment('a', { attempts: 6 })], {
      getCharge: () => Promise.reject(new PaymentGatewayError(true)),
    });
    await expect(settlement.run()).rejects.toThrow('1 cobranças');
    const { nextCheckAt, expiresAt } = table.get('a')!;
    expect(nextCheckAt).toEqual(expiresAt);
  });

  it('o gateway deu por vencida e o banco confirmou logo depois: ainda confirma a tempo', async () => {
    let status: GatewayCharge['status'] = 'expired';
    const confirmPayment = jest.fn(() => Promise.resolve());
    const { settlement, table, time } = setup(
      [payment('a', { expiresAt: START })],
      { getCharge: () => Promise.resolve(charge('a', status)) },
      { confirmPayment },
    );
    await settlement.run();
    expect(table.get('a')!.status).toBe('EXPIRED');
    time.now = table.get('a')!.nextCheckAt!.getTime();
    expect(time.now).toBe(START.getTime() + 10_000);

    status = 'paid';
    await settlement.run();
    expect(table.get('a')!.status).toBe('PAID');
    expect(confirmPayment).toHaveBeenCalledTimes(1);
  });

  it('as falhas do último minuto não esticam a espera depois dele', async () => {
    const { settlement, table, time } = setup([payment('a', { expiresAt: START })], {
      getCharge: () => Promise.reject(new PaymentGatewayError(true)),
    });
    while (time.now <= START.getTime() + 60_000) {
      await settlement.run().catch(() => undefined);
      const wait = table.get('a')!.nextCheckAt!.getTime() - time.now;
      expect(wait).toBeLessThanOrEqual(120_000);
      time.now += wait;
    }
    // Passado o prazo do pedido, a contagem volta a crescer.
    expect(table.get('a')!.attempts).toBe(3);
  });

  describe('log de cobrança em análise', () => {
    const errors = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    beforeEach(() => errors.mockClear());
    afterAll(() => errors.mockRestore());

    it('diz o que cobramos e o que o gateway respondeu', async () => {
      const { settlement, table } = setup([payment('a')], {
        getCharge: () => Promise.resolve({ ...charge('a', 'paid'), paidAmountCents: 1 }),
      });
      await settlement.run();
      expect(table.get('a')!.status).toBe('UNDER_REVIEW');
      expect(errors).toHaveBeenCalledTimes(1);
      expect(errors).toHaveBeenCalledWith(
        expect.stringMatching(/cobramos 3990 centavos.*"paidAmountCents":1/),
      );
    });

    it('não alarma se outra rodada já devolveu a cobrança durante a consulta', async () => {
      const context = setup([payment('a')], {
        getCharge: async () => {
          await context.change('a', { status: 'REFUNDED' });
          return charge('a', 'refunded');
        },
      });
      await context.settlement.run();
      expect(context.table.get('a')!.status).toBe('REFUNDED');
      expect(errors).not.toHaveBeenCalled();
    });
  });
});
