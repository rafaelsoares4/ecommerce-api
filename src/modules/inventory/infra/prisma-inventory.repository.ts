import { Injectable } from '@nestjs/common';
import { Transactions } from '../../../shared/database/transactions';
import type {
  HeldReservation,
  InventoryRepository,
  Movement,
  NewMovement,
  Reservation,
} from '../application/ports';

/**
 * Adaptador Prisma da porta InventoryRepository. Cada consulta lê `transactions.client` na hora,
 * então participa da transação em curso (inclusive a do carrinho). SQL cru só com o template
 * parametrizado do Prisma.
 */
@Injectable()
export class PrismaInventoryRepository implements InventoryRepository {
  constructor(private readonly transactions: Transactions) {}

  private get db() {
    return this.transactions.client;
  }

  async variantExists(variantId: string): Promise<boolean> {
    return (await this.db.productVariant.count({ where: { id: variantId } })) === 1;
  }

  async ensureLevel(variantId: string): Promise<void> {
    await this.db.$executeRaw`
      INSERT INTO inventory_levels (variant_id, on_hand, created_at, updated_at)
      VALUES (${variantId}::uuid, 0, now(), now())
      ON CONFLICT (variant_id) DO NOTHING`;
  }

  async lockLevel(variantId: string): Promise<number | null> {
    const rows = await this.db.$queryRaw<{ on_hand: number }[]>`
      SELECT on_hand FROM inventory_levels WHERE variant_id = ${variantId}::uuid FOR UPDATE`;
    return rows[0]?.on_hand ?? null;
  }

  async applyDelta(variantId: string, delta: number): Promise<number | null> {
    const rows = await this.db.$queryRaw<{ on_hand: number }[]>`
      UPDATE inventory_levels SET on_hand = on_hand + ${delta}, updated_at = now()
      WHERE variant_id = ${variantId}::uuid AND on_hand + ${delta} >= 0
      RETURNING on_hand`;
    return rows[0]?.on_hand ?? null;
  }

  async insertMovement(movement: NewMovement): Promise<void> {
    await this.db.stockMovement.create({ data: movement, select: { id: true } });
  }

  recentMovements(variantId: string, limit: number): Promise<Movement[]> {
    return this.db.stockMovement.findMany({
      where: { variantId },
      orderBy: { id: 'desc' },
      take: limit,
      select: {
        id: true,
        type: true,
        delta: true,
        onHandAfter: true,
        reason: true,
        actorId: true,
        createdAt: true,
      },
    });
  }

  async onHand(variantId: string): Promise<number> {
    const level = await this.db.inventoryLevel.findUnique({
      where: { variantId },
      select: { onHand: true },
    });
    return level?.onHand ?? 0;
  }

  async reservedByOthers(variantId: string, exceptHolder: string, now: Date): Promise<number> {
    const { _sum } = await this.db.stockReservation.aggregate({
      where: { variantId, holder: { not: exceptHolder }, expiresAt: { gt: now } },
      _sum: { quantity: true },
    });
    return _sum.quantity ?? 0;
  }

  findReservation(holder: string, variantId: string): Promise<HeldReservation | null> {
    return this.db.stockReservation.findUnique({
      where: { holder_variantId: { holder, variantId } },
      select: { variantId: true, quantity: true, expiresAt: true, heldSince: true },
    });
  }

  async upsertReservation(
    holder: string,
    { variantId, quantity, heldSince, expiresAt }: HeldReservation,
  ) {
    await this.db.stockReservation.upsert({
      where: { holder_variantId: { holder, variantId } },
      create: { holder, variantId, quantity, heldSince, expiresAt },
      update: { quantity, heldSince, expiresAt },
      select: { holder: true },
    });
  }

  async endReservation(holder: string, variantId: string, now: Date): Promise<void> {
    // LEAST: nunca adia o fim (nem passa do teto do CHECK).
    await this.db.$executeRaw`
      UPDATE stock_reservations SET expires_at = LEAST(expires_at, ${now}), updated_at = now()
      WHERE holder = ${holder} AND variant_id = ${variantId}::uuid`;
  }

  async endReservationsOf(holder: string, now: Date): Promise<void> {
    await this.db.$executeRaw`
      UPDATE stock_reservations SET expires_at = LEAST(expires_at, ${now}), updated_at = now()
      WHERE holder = ${holder} AND expires_at > ${now}`;
  }

  async deleteReservationsEndedBefore(before: Date): Promise<number> {
    const { count } = await this.db.stockReservation.deleteMany({
      where: { expiresAt: { lte: before } },
    });
    return count;
  }

  activeReservationsOf(holder: string, now: Date): Promise<Reservation[]> {
    return this.db.stockReservation.findMany({
      where: { holder, expiresAt: { gt: now } },
      select: { variantId: true, quantity: true, expiresAt: true },
    });
  }

  async available(variantIds: string[], now: Date): Promise<Map<string, number>> {
    const result = new Map(variantIds.map((id) => [id, 0]));
    if (variantIds.length === 0) return result;
    // Duas consultas em sequência, não em paralelo: dentro de uma transação, o cliente pg
    // não aceita consultas simultâneas (aviso de depreciação do pg 8.23).
    const levels = await this.db.inventoryLevel.findMany({
      where: { variantId: { in: variantIds } },
      select: { variantId: true, onHand: true },
    });
    const reserved = await this.db.stockReservation.groupBy({
      by: ['variantId'],
      where: { variantId: { in: variantIds }, expiresAt: { gt: now } },
      _sum: { quantity: true },
    });
    const held = new Map(reserved.map((r) => [r.variantId, r._sum.quantity ?? 0]));
    for (const { variantId, onHand } of levels) {
      result.set(variantId, Math.max(0, onHand - (held.get(variantId) ?? 0)));
    }
    return result;
  }

  async reserved(variantId: string, now: Date): Promise<number> {
    const { _sum } = await this.db.stockReservation.aggregate({
      where: { variantId, expiresAt: { gt: now } },
      _sum: { quantity: true },
    });
    return _sum.quantity ?? 0;
  }
}
