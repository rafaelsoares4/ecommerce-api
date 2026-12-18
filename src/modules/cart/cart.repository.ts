import { Injectable } from '@nestjs/common';
import { Transactions, type Db } from '../../shared/database/transactions';
import type { CartItemRow } from './cart-rules';

/** Carrinho. Toda consulta filtra pelo dono (`userId`), que vem do access token. */
export class CartQueries {
  /** Lido a cada consulta: dentro de `Transactions.run`, é o cliente da transação em curso. */
  constructor(private readonly client: () => Db) {}

  protected get db(): Db {
    return this.client();
  }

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

  /**
   * Trava o carrinho que já existe (false se não existe). Toda escrita começa pela linha do
   * carrinho, inclusive tirar e esvaziar: com a mesma ordem de travas que o `setItem`
   * (carrinho, saldo, reserva, item), escritas simultâneas do mesmo cliente não se travam em
   * ciclo. `FOR NO KEY UPDATE` conflita com a trava do `ON CONFLICT DO UPDATE`.
   */
  async lock(userId: string): Promise<boolean> {
    const rows = await this.db.$queryRaw<{ user_id: string }[]>`
      SELECT user_id FROM carts WHERE user_id = ${userId}::uuid FOR NO KEY UPDATE`;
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
  constructor(private readonly transactions: Transactions) {
    super(() => transactions.client);
  }

  /**
   * Pela transação compartilhada: o que o estoque grava dentro de `work` (a reserva) entra
   * na mesma transação do carrinho.
   */
  inTransaction<T>(work: (tx: CartQueries) => Promise<T>): Promise<T> {
    return this.transactions.run(() => work(this));
  }
}
