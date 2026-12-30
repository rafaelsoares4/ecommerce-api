import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../shared/database/prisma.service';
import type { CartItemRow } from './cart-rules';

type Db = PrismaService | Prisma.TransactionClient;

/** Carrinho. Toda consulta filtra pelo dono (`userId`), que vem do access token. */
export class CartQueries {
  constructor(protected readonly db: Db) {}

  /** Na ordem em que os itens entraram. */
  listItems(userId: string): Promise<CartItemRow[]> {
    return this.db.cartItem.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'asc' }, { variantId: 'asc' }],
      select: { variantId: true, quantity: true },
    });
  }

  /**
   * Cria o carrinho se ainda não existe e trava a linha dele até o fim da transação: as
   * escritas do mesmo cliente passam uma de cada vez, e o teto de itens vale com pedidos
   * simultâneos (ASVS 2.3.4). Só cliente tem carrinho: sem perfil, nada é criado e devolve false.
   */
  async lockOrCreate(userId: string): Promise<boolean> {
    const rows = await this.db.$queryRaw<{ user_id: string }[]>`
      INSERT INTO carts (user_id, created_at, updated_at)
      SELECT user_id, now(), now() FROM customer_profiles WHERE user_id = ${userId}::uuid
      ON CONFLICT (user_id) DO UPDATE SET updated_at = now()
      RETURNING user_id`;
    return rows.length === 1;
  }

  countItems(userId: string): Promise<number> {
    return this.db.cartItem.count({ where: { userId } });
  }

  async hasItem(userId: string, variantId: string): Promise<boolean> {
    return (await this.db.cartItem.count({ where: { userId, variantId } })) === 1;
  }

  async setItem(userId: string, variantId: string, quantity: number): Promise<void> {
    await this.db.cartItem.upsert({
      where: { userId_variantId: { userId, variantId } },
      create: { userId, variantId, quantity },
      update: { quantity },
      select: { variantId: true },
    });
  }

  async removeItem(userId: string, variantId: string): Promise<boolean> {
    const { count } = await this.db.cartItem.deleteMany({ where: { userId, variantId } });
    return count === 1;
  }

  async clear(userId: string): Promise<void> {
    await this.db.cartItem.deleteMany({ where: { userId } });
  }
}

@Injectable()
export class CartRepository extends CartQueries {
  constructor(private readonly prisma: PrismaService) {
    super(prisma);
  }

  inTransaction<T>(work: (tx: CartQueries) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((tx) => work(new CartQueries(tx)));
  }
}
