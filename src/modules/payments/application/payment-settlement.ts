import { Inject, Injectable, Logger } from '@nestjs/common';
import { OrderLifecycle } from '../../orders/application/order-lifecycle';
import { PaymentRefusedError } from '../../orders/orders.module';
import {
  beforeOrderDeadline,
  canTransition,
  CHECK_INTERVAL_MS,
  MAX_OPEN_FAILURES,
  matches,
  nextExpiredCheck,
  nextOpenCheck,
  outcome,
  retryDelayMs,
  type GatewayCharge,
} from '../domain/payment';
import { ChargeRegistration } from './charge-registration';
import {
  CLOCK,
  PAYMENT_GATEWAY,
  PAYMENT_REPOSITORY,
  PaymentGatewayError,
  UNIT_OF_WORK,
  type Clock,
  type GatewayEvent,
  type Payment,
  type PaymentChange,
  type PaymentGateway,
  type PaymentRepository,
  type UnitOfWork,
} from './ports';

const BATCH = 50;
/** Teto de uma rodada: os outros jobs usam a mesma fila. O que sobra fica para a próxima. */
const ROUND_MS = 30_000;

/**
 * Leva cada cobrança ao estado que o gateway informa. O webhook só adianta a consulta: quem
 * decide é a resposta do gateway, então aviso repetido, fora de ordem ou perdido dá no mesmo.
 *
 * A chamada ao gateway fica sempre fora da transação; depois dela a cobrança é travada e o
 * estado conferido de novo. Pode rodar em paralelo sem repetir efeito.
 * Ordem das travas: cobrança, pedido, saldos (por variante).
 */
@Injectable()
export class PaymentSettlement {
  private readonly logger = new Logger('Payments');

  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: PaymentRepository,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly registration: ChargeRegistration,
    private readonly orders: OrderLifecycle,
  ) {}

  /** Guarda o aviso e adianta a consulta, na mesma transação. Repetido não tem efeito. */
  async receive(event: GatewayEvent): Promise<void> {
    const result = await this.uow.run(async () => {
      const payment = await this.payments.find(event.reference);
      const isNew = await this.payments.insertEvent(event, payment?.id ?? null);
      if (!isNew) return 'repetido';
      if (!payment) return 'referência desconhecida';
      await this.payments.wake(payment.id, this.clock.now());
      return 'aceito';
    });
    this.logger.log(`Evento ${event.id} (${event.type}): ${result}`);
  }

  /** Uma rodada: abre os reembolsos de pedidos cancelados e consulta o que está na hora. */
  async run(): Promise<number> {
    await this.openRefunds();
    return this.syncDue();
  }

  private async openRefunds(): Promise<void> {
    for (const id of await this.payments.findPaidOfCanceledOrders(BATCH)) {
      await this.transition(id, {
        status: 'REFUND_PENDING',
        refundReason: 'ORDER_CANCELED',
        nextCheckAt: this.clock.now(),
      });
    }
  }

  /**
   * A falha de uma cobrança não segura as outras e aparece no fim. Com o gateway fora do ar, a
   * rodada para na primeira: insistir em cada uma só seguraria os outros jobs.
   */
  private async syncDue(): Promise<number> {
    const failures: unknown[] = [];
    let synced = 0;
    const stopAt = this.clock.now().getTime() + ROUND_MS;
    for (const id of await this.payments.findDue(this.clock.now(), BATCH)) {
      if (this.clock.now().getTime() >= stopAt) break;
      const payment = await this.payments.find(id);
      if (!payment) continue;
      try {
        await this.sync(payment);
        synced++;
      } catch (error) {
        failures.push(new Error(`Cobrança ${id} não atualizada`, { cause: error }));
        await this.retryLater(payment);
        if (error instanceof PaymentGatewayError && error.outage) break;
      }
    }
    if (failures.length > 0) {
      throw new AggregateError(failures, `${failures.length} cobranças não atualizadas`);
    }
    return synced;
  }

  private async sync(payment: Payment): Promise<void> {
    if (payment.status === 'REFUND_PENDING') return this.refund(payment);
    if (payment.status !== 'PENDING' && payment.status !== 'EXPIRED') return;
    if (!payment.gatewayChargeId) return this.finishRegistration(payment);

    const charge = await this.gateway.getCharge(payment.gatewayChargeId);
    const next = outcome(payment, charge);
    if (next === null) return this.checkAgainIn(CHECK_INTERVAL_MS, payment, 0);
    if (next === 'PAID') return this.confirm(payment.id);
    if (next === 'EXPIRED') return this.expire(payment);
    const applied = await this.transition(payment.id, { status: next, nextCheckAt: null });
    // Se outra execução já resolveu a cobrança, a divergência é só desta leitura antiga.
    if (applied) this.logger.error(divergence(payment, charge));
  }

  /** O gateway não respondeu à criação. Sem código, ninguém pagou: vencida, é só encerrar. */
  private async finishRegistration(payment: Payment): Promise<void> {
    if (this.clock.now() >= payment.expiresAt) return this.expire(payment);
    await this.registration.register(payment);
    await this.checkAgainIn(CHECK_INTERVAL_MS, payment, 0);
  }

  /**
   * Vencida, segue consultada até o pedido vencer e uma última vez 1 h depois; sem código, ninguém
   * pode ter pago, e ela sai já. A decisão é pelo horário, não pelo status: outro aviso ou uma
   * queda no meio não cancelam a última consulta. Um aviso de pagamento que chegou durante a consulta fica: o que vale
   * é o horário lido antes dela, e `reschedule` não mexe num que mudou.
   */
  private async expire(payment: Payment): Promise<void> {
    await this.transition(payment.id, { status: 'EXPIRED' });
    const nextCheckAt = payment.gatewayChargeId
      ? nextExpiredCheck(payment.expiresAt, this.clock.now())
      : null;
    await this.payments.reschedule(payment, { nextCheckAt, attempts: 0 });
  }

  /** O dinheiro entrou: confirma o pedido na mesma transação ou, se ele não vale mais, devolve. */
  private async confirm(id: string): Promise<void> {
    const paidAt = this.clock.now();
    try {
      await this.transition(id, { status: 'PAID', paidAt, nextCheckAt: null }, (payment) =>
        this.orders.confirmPayment(payment.orderId),
      );
    } catch (error) {
      if (!(error instanceof PaymentRefusedError)) throw error;
      // Outra transação: a primeira precisa ser desfeita, com a baixa parcial do estoque.
      const applied = await this.transition(id, {
        status: 'REFUND_PENDING',
        paidAt,
        refundReason: 'PAYMENT_REFUSED',
        nextCheckAt: paidAt,
      });
      if (applied) this.logger.warn(`Cobrança ${id} será devolvida: ${error.message}`);
    }
  }

  private async refund(payment: Payment): Promise<void> {
    if (!payment.gatewayChargeId) throw new Error(`Cobrança ${payment.id} paga sem id do gateway`);
    const charge = await this.requestRefund(payment, payment.gatewayChargeId);
    if (!matches(payment, charge)) throw new PaymentGatewayError(false);
    if (charge.status !== 'refunded') return this.checkAgainIn(CHECK_INTERVAL_MS, payment, 0);

    await this.transition(
      payment.id,
      { status: 'REFUNDED', refundedAt: this.clock.now(), nextCheckAt: null },
      async ({ orderId, refundReason }) => {
        // No pagamento recusado, o pedido nunca chegou a ser pago.
        if (refundReason === 'ORDER_CANCELED') await this.orders.markRefunded(orderId);
      },
    );
  }

  /**
   * Depois de uma falha, pergunta antes de repetir: se o reembolso saiu e só a resposta se
   * perdeu, o gateway pode já ter esquecido a chave de idempotência e recusar para sempre.
   */
  private async requestRefund(payment: Payment, chargeId: string): Promise<GatewayCharge> {
    if (payment.attempts > 0) {
      const charge = await this.gateway.getCharge(chargeId);
      if (charge.status === 'refunded') return charge;
    }
    return this.gateway.refund({
      chargeId,
      reference: payment.id,
      amountCents: payment.amountCents,
    });
  }

  /**
   * Única porta de mudança de status: trava a cobrança e só grava se a transição ainda vale.
   * Devolve se gravou.
   */
  private transition(
    id: string,
    change: PaymentChange,
    alongside?: (payment: Payment) => Promise<void>,
  ): Promise<boolean> {
    return this.uow.run(async () => {
      const payment = await this.payments.lock(id);
      // Outra execução já levou a cobrança adiante.
      if (!payment || !canTransition(payment.status, change.status, change.refundReason))
        return false;
      await this.payments.update(id, change);
      await alongside?.(payment);
      return true;
    });
  }

  private retryLater(payment: Payment): Promise<void> {
    const failures = payment.attempts + 1;
    const open =
      payment.status !== 'REFUND_PENDING' &&
      beforeOrderDeadline(payment.expiresAt, this.clock.now());
    return this.checkAgainIn(
      retryDelayMs(payment.attempts),
      payment,
      open ? Math.min(failures, MAX_OPEN_FAILURES) : failures,
    );
  }

  private checkAgainIn(delayMs: number, payment: Payment, attempts: number): Promise<void> {
    const now = this.clock.now();
    const nextCheckAt =
      payment.status === 'REFUND_PENDING'
        ? new Date(now.getTime() + delayMs)
        : nextOpenCheck(payment.expiresAt, now, delayMs);
    return this.payments.reschedule(payment, { nextCheckAt, attempts });
  }
}

/** O que a equipe precisa para resolver à mão. Textos do gateway entre aspas e escapados. */
function divergence(payment: Payment, charge: GatewayCharge): string {
  const { status, reference, currency, amountCents, paidAmountCents } = charge;
  const answer = JSON.stringify({ status, reference, currency, amountCents, paidAmountCents });
  return `Cobrança ${payment.id} em análise: cobramos ${payment.amountCents} centavos (BRL) e o gateway respondeu ${answer}`;
}
