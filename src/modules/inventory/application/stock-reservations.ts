import { Inject, Injectable } from '@nestjs/common';
import {
  HOLD_COOLDOWN_MS,
  InsufficientStockError,
  StockLevel,
  holdStart,
  inLockOrder,
  reservationExpiry,
  type StockItem,
} from '../domain/stock';
import {
  CLOCK,
  INVENTORY_REPOSITORY,
  UNIT_OF_WORK,
  type Clock,
  type InventoryRepository,
  type Reservation,
  type UnitOfWork,
} from './ports';

/**
 * Casos de uso das reservas. Exportado pelo módulo: o carrinho (e depois o pedido) prende e
 * solta unidades por aqui. Cada operação roda na transação de quem chamou, se houver.
 */
@Injectable()
export class StockReservations {
  constructor(
    @Inject(INVENTORY_REPOSITORY) private readonly repo: InventoryRepository,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * O dono passa a ter exatamente `quantity` unidades da variante, por mais 30 minutos, até o
   * teto de 2 h desde o início da reserva contínua (que sobrevive a tirar e pôr o item).
   * Trava o saldo da variante antes de somar as reservas, então pedidos simultâneos de donos
   * diferentes passam um de cada vez e nunca prendem mais do que o físico (ASVS 2.3.4).
   */
  hold(holder: string, variantId: string, quantity: number): Promise<void> {
    return this.uow.run(async () => {
      const onHand = await this.repo.lockLevel(variantId);
      if (onHand === null) throw new InsufficientStockError();
      const now = this.clock.now();
      const current = await this.repo.findReservation(holder, variantId);
      // Vencida não conta como já reservada, mas o início dela ainda vale para o teto.
      const active = current && current.expiresAt > now ? current : null;
      const heldSince = holdStart(current, now);
      const level = new StockLevel(
        onHand,
        await this.repo.reservedByOthers(variantId, holder, now),
        active?.quantity ?? 0,
      );
      level.assertCanHold(quantity);
      await this.repo.upsertReservation(holder, {
        variantId,
        quantity,
        heldSince,
        expiresAt: reservationExpiry(now, heldSince),
      });
    });
  }

  /**
   * O pedido assume as unidades do carrinho até `expiresAt`. Se a reserva do carrinho venceu,
   * vale o que estiver livre agora. Mais estrito que o `hold`: tem de caber no físico, porque
   * daqui sai uma venda. Falhou um item, a transação desfaz todos.
   */
  transfer(from: string, to: string, items: readonly StockItem[], expiresAt: Date): Promise<void> {
    return this.uow.run(async () => {
      const now = this.clock.now();
      for (const { variantId, quantity } of inLockOrder(items)) {
        const onHand = await this.repo.lockLevel(variantId);
        if (onHand === null) throw new InsufficientStockError();
        const others = await this.repo.reservedByOthers(variantId, from, now);
        new StockLevel(onHand, others, 0).assertCanHold(quantity);
        await this.repo.upsertReservation(to, { variantId, quantity, heldSince: now, expiresAt });
      }
      // Um UPDATE só, e só nas reservas no prazo: não disputa linhas com a limpeza.
      await this.repo.endReservationsOf(from, now);
    });
  }

  /** Solta as unidades na hora; a linha fica até a limpeza, para o teto valer. */
  release(holder: string, variantId: string): Promise<void> {
    return this.uow.run(() => this.repo.endReservation(holder, variantId, this.clock.now()));
  }

  releaseAll(holder: string): Promise<void> {
    return this.uow.run(() => this.repo.endReservationsOf(holder, this.clock.now()));
  }

  /** Reservas no prazo deste dono. */
  activeOf(holder: string): Promise<Reservation[]> {
    return this.repo.activeReservationsOf(holder, this.clock.now());
  }

  /**
   * Apaga as reservas que acabaram há mais de 30 min (a espera do teto). Acabada já não conta
   * no disponível; isto só limpa a tabela.
   * Roda no job de manutenção (modules/jobs).
   */
  releaseExpired(): Promise<number> {
    return this.repo.deleteReservationsEndedBefore(
      new Date(this.clock.now().getTime() - HOLD_COOLDOWN_MS),
    );
  }
}
