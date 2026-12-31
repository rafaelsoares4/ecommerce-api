import { Inject, Injectable } from '@nestjs/common';
import { NotFoundError } from '../../../shared/errors/application-errors';
import { refundPending, type OrderStatus } from '../domain/order';
import { ORDER_REPOSITORY, type Order, type OrderRepository, type OrderSummary } from './ports';

/** Leituras. O cliente só enxerga os próprios pedidos; o autor das mudanças é só do admin. */
@Injectable()
export class OrderQueries {
  constructor(@Inject(ORDER_REPOSITORY) private readonly orders: OrderRepository) {}

  async listOwn(userId: string, page: { cursor?: string; limit: number }) {
    const { items, nextCursor } = await this.orders.list({ ...page, ownerId: userId });
    return { items: items.map(customerSummary), nextCursor };
  }

  async getOwn(userId: string, id: string) {
    const order = await this.mustFind(id, userId);
    return {
      ...customerSummary(order),
      ...details(order),
      history: order.history.map(({ to, at }) => ({ status: to, at })),
    };
  }

  /** Sem endereço nem nome: a lista do admin mostra o mínimo (LGPD); o detalhe traz. */
  async list(query: { status?: OrderStatus; cursor?: string; limit: number }) {
    const { items, nextCursor } = await this.orders.list(query);
    return { items: items.map(adminSummary), nextCursor };
  }

  async get(id: string) {
    const order = await this.mustFind(id);
    return { ...adminSummary(order), ...details(order), history: order.history };
  }

  private async mustFind(id: string, ownerId?: string): Promise<Order> {
    const order = await this.orders.find(id, ownerId);
    if (!order) throw new NotFoundError('Pedido não encontrado');
    return order;
  }
}

function customerSummary(order: OrderSummary) {
  return {
    id: order.id,
    status: order.status,
    totalCents: order.totalCents,
    /** Até quando pagar; null quando não há mais o que pagar. */
    payUntil: order.status === 'PENDING' ? order.expiresAt : null,
    paidAt: order.paidAt,
    refundedAt: order.refundedAt,
    cancelReason: order.cancelReason,
    refundPending: refundPending(order),
    createdAt: order.createdAt,
  };
}

function adminSummary(order: OrderSummary) {
  return { ...customerSummary(order), userId: order.userId };
}

function details(order: Order) {
  return {
    items: order.items.map((item) => ({
      ...item,
      lineTotalCents: item.unitPriceCents * item.quantity,
    })),
    subtotalCents: order.subtotalCents,
    shippingCents: order.shippingCents,
    address: order.address,
  };
}
