import { Inject, Injectable } from '@nestjs/common';
import { RateLimiter, type RateLimit } from '../../../shared/cache/rate-limiter';
import { DomainError, NotFoundError } from '../../../shared/errors/application-errors';
import { OrderQueries } from '../../orders/application/order-queries';
import {
  CHECK_INTERVAL_MS,
  chargeDeadline,
  nextOpenCheck,
  type PaymentStatus,
} from '../domain/payment';
import { ChargeRegistration } from './charge-registration';
import {
  CLOCK,
  PAYMENT_REPOSITORY,
  type Clock,
  type Payment,
  type PaymentRepository,
} from './ports';

/** Enquanto o gateway não responde, cada tentativa é uma chamada externa. */
export const PAYMENT_LIMIT: RateLimit = {
  name: 'payment',
  max: 20,
  windowSeconds: 10 * 60,
  message: 'Muitas tentativas de pagamento; tente de novo mais tarde',
};

/** A cobrança vista pelo cliente dono do pedido e pela equipe. */
@Injectable()
export class OrderPayment {
  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: PaymentRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly orders: OrderQueries,
    private readonly registration: ChargeRegistration,
    private readonly limiter: RateLimiter,
  ) {}

  /**
   * Devolve o Pix do pedido, criando na primeira vez. O valor sai do pedido gravado, nunca de
   * quem chama. Repetir devolve o mesmo código, inclusive com envios simultâneos.
   */
  async start(userId: string, orderId: string) {
    await this.limiter.hit(PAYMENT_LIMIT, userId);
    const order = await this.orders.getOwn(userId, orderId);
    const now = this.clock.now();
    const expiresAt = chargeDeadline(order.payUntil, now);
    if (order.totalCents === 0) throw new DomainError('Este pedido não tem valor a pagar');

    await this.payments.insertOnce({
      orderId,
      amountCents: order.totalCents,
      expiresAt,
      nextCheckAt: nextOpenCheck(expiresAt, now, CHECK_INTERVAL_MS),
    });
    const payment = await this.mustFind(orderId);
    if (payment.status !== 'PENDING') {
      throw new DomainError('Este pedido já teve um pagamento; consulte a situação dele');
    }
    if (!payment.pixCode) await this.registration.register(payment);
    return this.getOwn(userId, orderId);
  }

  /** Pedido de outro cliente ou sem cobrança: 404. */
  async getOwn(userId: string, orderId: string) {
    const order = await this.orders.getOwn(userId, orderId);
    const payment = await this.mustFind(orderId);
    const payable =
      payment.status === 'PENDING' &&
      order.status === 'PENDING' &&
      this.clock.now() < payment.expiresAt;
    return {
      status: payment.status,
      amountCents: payment.amountCents,
      /** Só enquanto dá para pagar: um código antigo levaria a um pagamento a devolver. */
      pixCode: payable ? payment.pixCode : null,
      expiresAt: payment.expiresAt,
      paidAt: payment.paidAt,
      refundedAt: payment.refundedAt,
    };
  }

  /** Para a equipe achar o que ficou em análise ou com reembolso parado. Sem o código Pix. */
  async list(query: { status?: PaymentStatus; cursor?: string; limit: number }) {
    const { items, nextCursor } = await this.payments.list(query);
    return { items: items.map(adminView), nextCursor };
  }

  private async mustFind(orderId: string): Promise<Payment> {
    const payment = await this.payments.findByOrder(orderId);
    if (!payment) throw new NotFoundError('Este pedido ainda não tem pagamento');
    return payment;
  }
}

function adminView(payment: Payment) {
  return {
    id: payment.id,
    orderId: payment.orderId,
    status: payment.status,
    amountCents: payment.amountCents,
    gatewayChargeId: payment.gatewayChargeId,
    expiresAt: payment.expiresAt,
    paidAt: payment.paidAt,
    refundReason: payment.refundReason,
    refundedAt: payment.refundedAt,
    nextCheckAt: payment.nextCheckAt,
    failedAttempts: payment.attempts,
    createdAt: payment.createdAt,
  };
}
