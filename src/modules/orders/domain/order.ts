import { DomainError } from '../../../shared/errors/application-errors';

/**
 * Regras do pedido. TypeScript puro: nada de Nest, Prisma ou infraestrutura.
 * Limites documentados como regra de negócio (ASVS 2.1.3).
 */

/** Prazo do pagamento. O estoque fica preso ao pedido pelo mesmo tempo. */
export const PAYMENT_WINDOW_MS = 30 * 60 * 1000;

/** Pedidos aguardando pagamento por cliente, para eles não prenderem o estoque da loja. */
export const MAX_PENDING_ORDERS = 3;

export const ORDER_STATUSES = ['PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELED'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type CancelReason = 'CUSTOMER' | 'ADMIN' | 'EXPIRED';

const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING: ['PAID', 'CANCELED'],
  PAID: ['SHIPPED', 'CANCELED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [],
  CANCELED: [],
};

const LABEL: Record<OrderStatus, string> = {
  PENDING: 'aguardando pagamento',
  PAID: 'pago',
  SHIPPED: 'enviado',
  DELIVERED: 'entregue',
  CANCELED: 'cancelado',
};

/** Única porta de mudança de status: só anda na ordem (ASVS 2.3.1). */
export function assertTransition(from: OrderStatus, to: OrderStatus): void {
  if (!TRANSITIONS[from].includes(to)) {
    throw new DomainError(`Um pedido ${LABEL[from]} não pode passar a ${LABEL[to]}`);
  }
}

export function paymentDeadline(now: Date): Date {
  return new Date(now.getTime() + PAYMENT_WINDOW_MS);
}

/**
 * O pagamento chegou, mas o pedido não pode mais ser atendido (prazo vencido, cancelado ou sem
 * estoque). Classe própria, para quem chama saber que deve devolver o dinheiro.
 */
export class PaymentRefusedError extends DomainError {}

/**
 * Confere se o pagamento ainda vale. `false` = já confirmado antes (webhook repetido): não há o
 * que fazer, mesmo se o pedido pago foi cancelado depois e está em reembolso.
 */
export function acceptsPayment(
  order: { status: OrderStatus; paidAt: Date | null; expiresAt: Date },
  now: Date,
): boolean {
  if (order.paidAt !== null) return false;
  if (order.status === 'CANCELED') throw new PaymentRefusedError('Este pedido foi cancelado');
  assertTransition(order.status, 'PAID');
  assertWithinDeadline(order.expiresAt, now);
  return true;
}

/** Depois do prazo o estoque já está livre para outros: o pagamento atrasado é recusado. */
export function assertWithinDeadline(expiresAt: Date, now: Date): void {
  if (now >= expiresAt) throw new PaymentRefusedError('O prazo de pagamento deste pedido acabou');
}

export function assertRoomForOrder(pending: number): void {
  if (pending >= MAX_PENDING_ORDERS) {
    throw new DomainError(
      `Você já tem ${MAX_PENDING_ORDERS} pedidos aguardando pagamento; pague ou cancele um deles`,
    );
  }
}

/** O cliente pagou e o pedido foi cancelado: falta devolver o dinheiro. */
export function refundPending(order: {
  status: OrderStatus;
  paidAt: Date | null;
  refundedAt: Date | null;
}): boolean {
  return order.status === 'CANCELED' && order.paidAt !== null && order.refundedAt === null;
}
