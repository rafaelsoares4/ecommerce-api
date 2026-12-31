import { Injectable } from '@nestjs/common';
import type { Payment as PaymentRow } from '../../../generated/prisma/client';
import { Transactions } from '../../../shared/database/transactions';
import type {
  GatewayEvent,
  NewPayment,
  Payment,
  PaymentChange,
  PaymentRepository,
} from '../application/ports';
import type { PaymentStatus } from '../domain/payment';

/** Estados em que ainda falta algo do gateway. */
const OPEN: PaymentStatus[] = ['PENDING', 'EXPIRED', 'REFUND_PENDING'];

/** Adaptador Prisma da porta PaymentRepository; participa da transação em curso. */
@Injectable()
export class PrismaPaymentRepository implements PaymentRepository {
  constructor(private readonly transactions: Transactions) {}

  private get db() {
    return this.transactions.client;
  }

  async insertOnce(payment: NewPayment): Promise<void> {
    await this.db.payment.createMany({ data: payment, skipDuplicates: true });
  }

  async find(id: string): Promise<Payment | null> {
    return toPayment(await this.db.payment.findUnique({ where: { id } }));
  }

  async findByOrder(orderId: string): Promise<Payment | null> {
    return toPayment(await this.db.payment.findUnique({ where: { orderId } }));
  }

  async lock(id: string): Promise<Payment | null> {
    await this.db.$queryRaw`SELECT id FROM payments WHERE id = ${id}::uuid FOR UPDATE`;
    return this.find(id);
  }

  async saveCharge(id: string, charge: { id: string; pixCode: string }): Promise<void> {
    await this.db.payment.updateMany({
      where: { id, status: 'PENDING', gatewayChargeId: null },
      data: { gatewayChargeId: charge.id, pixCode: charge.pixCode },
    });
  }

  async update(id: string, change: PaymentChange): Promise<void> {
    await this.db.payment.update({
      where: { id },
      data: { ...change, attempts: 0 },
      select: { id: true },
    });
  }

  async reschedule(
    { id, nextCheckAt: seen }: Payment,
    next: { nextCheckAt: Date | null; attempts: number },
  ): Promise<void> {
    await this.db.payment.updateMany({ where: { id, nextCheckAt: seen }, data: next });
  }

  async findDue(now: Date, limit: number): Promise<string[]> {
    const rows = await this.db.payment.findMany({
      where: { nextCheckAt: { lte: now }, status: { in: OPEN } },
      orderBy: { nextCheckAt: 'asc' },
      take: limit,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /**
   * SQL à mão, por causa do plano (medido com 200 mil pedidos: 0,2 ms contra 280 ms). O Prisma
   * manda os status como parâmetro convertido, e aí o Postgres não usa o índice parcial
   * `orders_refund_pending_idx`; com JOIN, ele superestima os pendentes e lê todas as vendas.
   */
  async findPaidOfCanceledOrders(limit: number): Promise<string[]> {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      SELECT id FROM payments
      WHERE status = 'PAID' AND order_id = ANY (ARRAY(
        SELECT id FROM orders
        WHERE status = 'CANCELED' AND paid_at IS NOT NULL AND refunded_at IS NULL
      ))
      LIMIT ${limit}`;
    return rows.map((row) => row.id);
  }

  async insertEvent(event: GatewayEvent, paymentId: string | null): Promise<boolean> {
    const { count } = await this.db.paymentEvent.createMany({
      data: { id: event.id, type: event.type, gatewayChargeId: event.chargeId, paymentId },
      skipDuplicates: true,
    });
    return count === 1;
  }

  async wake(id: string, now: Date): Promise<void> {
    await this.db.payment.updateMany({
      where: { id, status: { in: OPEN } },
      data: { nextCheckAt: now, attempts: 0 },
    });
  }

  /** Mais novas primeiro (UUID v7 cresce com o tempo); o cursor é o último id da página. */
  async list(filter: { status?: PaymentStatus; cursor?: string; limit: number }) {
    const rows = await this.db.payment.findMany({
      where: { status: filter.status, id: { lt: filter.cursor } },
      orderBy: { id: 'desc' },
      take: filter.limit + 1,
    });
    const items = rows.slice(0, filter.limit).map(convert);
    return { items, nextCursor: rows.length > filter.limit ? items[items.length - 1].id : null };
  }
}

function toPayment(row: PaymentRow | null): Payment | null {
  return row && convert(row);
}

/** A coluna BIGINT vira número: o teto de um pedido cabe com folga em Number.MAX_SAFE_INTEGER. */
function convert({ amountCents, ...row }: PaymentRow): Payment {
  return { ...row, amountCents: Number(amountCents) };
}
