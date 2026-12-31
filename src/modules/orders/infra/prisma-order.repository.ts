import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import { Transactions } from '../../../shared/database/transactions';
import type { OrderStatus } from '../domain/order';
import type {
  NewOrder,
  Order,
  OrderForChange,
  OrderPage,
  OrderRepository,
  OrderSummary,
  StatusUpdate,
} from '../application/ports';

const summarySelect = {
  id: true,
  userId: true,
  status: true,
  totalCents: true,
  expiresAt: true,
  paidAt: true,
  refundedAt: true,
  cancelReason: true,
  createdAt: true,
} satisfies Prisma.OrderSelect;

const orderSelect = {
  ...summarySelect,
  subtotalCents: true,
  shippingCents: true,
  recipient: true,
  zipCode: true,
  street: true,
  number: true,
  complement: true,
  district: true,
  city: true,
  state: true,
  items: {
    orderBy: { variantId: 'asc' },
    select: {
      variantId: true,
      sku: true,
      productName: true,
      selection: true,
      unitPriceCents: true,
      quantity: true,
    },
  },
  history: {
    orderBy: { id: 'asc' },
    select: { fromStatus: true, toStatus: true, actorId: true, createdAt: true },
  },
} satisfies Prisma.OrderSelect;

type SummaryRow = Prisma.OrderGetPayload<{ select: typeof summarySelect }>;

/** Adaptador Prisma da porta OrderRepository; participa da transação em curso. */
@Injectable()
export class PrismaOrderRepository implements OrderRepository {
  constructor(private readonly transactions: Transactions) {}

  private get db() {
    return this.transactions.client;
  }

  async insert({ address, items, ...order }: NewOrder): Promise<string> {
    const { id } = await this.db.order.create({
      data: {
        ...order,
        ...address,
        items: { createMany: { data: items } },
        history: { create: { toStatus: 'PENDING', actorId: order.userId } },
      },
      select: { id: true },
    });
    return id;
  }

  findByKey(userId: string, idempotencyKey: string) {
    return this.db.order.findUnique({
      where: { userId_idempotencyKey: { userId, idempotencyKey } },
      select: { id: true, requestHash: true },
    });
  }

  countPending(userId: string, now: Date): Promise<number> {
    return this.db.order.count({ where: { userId, status: 'PENDING', expiresAt: { gt: now } } });
  }

  async lock(id: string, ownerId?: string): Promise<boolean> {
    const rows = await this.db.$queryRaw<{ user_id: string }[]>`
      SELECT user_id FROM orders WHERE id = ${id}::uuid FOR UPDATE`;
    return rows.length === 1 && (ownerId === undefined || rows[0].user_id === ownerId);
  }

  findForChange(id: string): Promise<OrderForChange | null> {
    return this.db.order.findUnique({
      where: { id },
      select: {
        id: true,
        userId: true,
        status: true,
        expiresAt: true,
        paidAt: true,
        refundedAt: true,
        items: { select: { variantId: true, quantity: true } },
      },
    });
  }

  async updateStatus(id: string, change: StatusUpdate): Promise<void> {
    await this.db.order.update({
      where: { id },
      data: {
        status: change.to,
        paidAt: change.paidAt,
        cancelReason: change.cancelReason,
        history: {
          create: { fromStatus: change.from, toStatus: change.to, actorId: change.actorId },
        },
      },
      select: { id: true },
    });
  }

  async markRefunded(id: string, refundedAt: Date): Promise<void> {
    await this.db.order.update({ where: { id }, data: { refundedAt }, select: { id: true } });
  }

  async find(id: string, ownerId?: string): Promise<Order | null> {
    const row = await this.db.order.findFirst({
      where: { id, userId: ownerId },
      select: orderSelect,
    });
    if (!row) return null;
    return {
      ...toSummary(row),
      subtotalCents: Number(row.subtotalCents),
      shippingCents: Number(row.shippingCents),
      address: {
        recipient: row.recipient,
        zipCode: row.zipCode,
        street: row.street,
        number: row.number,
        complement: row.complement,
        district: row.district,
        city: row.city,
        state: row.state,
      },
      items: row.items.map((item) => ({
        ...item,
        selection: item.selection as Record<string, string>,
      })),
      history: row.history.map((h) => ({
        from: h.fromStatus,
        to: h.toStatus,
        actorId: h.actorId,
        at: h.createdAt,
      })),
    };
  }

  /** Mais novos primeiro (UUID v7 cresce com o tempo); o cursor é o último id da página. */
  async list(filter: {
    ownerId?: string;
    status?: OrderStatus;
    cursor?: string;
    limit: number;
  }): Promise<OrderPage> {
    const rows = await this.db.order.findMany({
      where: { userId: filter.ownerId, status: filter.status, id: { lt: filter.cursor } },
      orderBy: { id: 'desc' },
      take: filter.limit + 1,
      select: summarySelect,
    });
    const items = rows.slice(0, filter.limit).map(toSummary);
    return { items, nextCursor: rows.length > filter.limit ? items[items.length - 1].id : null };
  }

  async findExpired(now: Date, limit: number): Promise<string[]> {
    const rows = await this.db.order.findMany({
      where: { status: 'PENDING', expiresAt: { lte: now } },
      orderBy: { expiresAt: 'asc' },
      take: limit,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }
}

/** Colunas BIGINT viram número: o teto de um pedido cabe com folga em Number.MAX_SAFE_INTEGER. */
function toSummary(row: SummaryRow): OrderSummary {
  return {
    id: row.id,
    userId: row.userId,
    status: row.status,
    totalCents: Number(row.totalCents),
    expiresAt: row.expiresAt,
    paidAt: row.paidAt,
    refundedAt: row.refundedAt,
    cancelReason: row.cancelReason,
    createdAt: row.createdAt,
  };
}
