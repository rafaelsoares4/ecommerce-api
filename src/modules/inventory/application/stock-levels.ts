import { Inject, Injectable } from '@nestjs/common';
import { NotFoundError } from '../../../shared/errors/application-errors';
import {
  InsufficientStockError,
  NegativeStockError,
  inLockOrder,
  movementDelta,
  stockStatus,
  type ManualMovementType,
  type StockItem,
  type StockStatus,
} from '../domain/stock';
import {
  CLOCK,
  INVENTORY_REPOSITORY,
  UNIT_OF_WORK,
  type Clock,
  type InventoryRepository,
  type Movement,
  type UnitOfWork,
} from './ports';

export interface StockLevelView {
  variantId: string;
  onHand: number;
  reserved: number;
  available: number;
  status: StockStatus;
  movements: Movement[];
}

export interface RecordMovementInput {
  variantId: string;
  type: ManualMovementType;
  quantity: number;
  reason: string;
  actorId: string;
}

/** Quem causou o movimento e por quê. */
export interface MovementOrigin {
  actorId: string;
  reason: string;
}

const RECENT_MOVEMENTS = 20;

/** Saldo físico: entradas e ajustes do admin, consulta do saldo e situação para a vitrine. */
@Injectable()
export class StockLevels {
  constructor(
    @Inject(INVENTORY_REPOSITORY) private readonly repo: InventoryRepository,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Lança uma entrada ou um ajuste. A baixa é um UPDATE condicional atômico (não vende o que
   * não tem, sem travar antes), e o movimento entra na mesma transação, com o saldo que deixou.
   */
  async record(input: RecordMovementInput): Promise<StockLevelView> {
    const delta = movementDelta(input.type, input.quantity);
    await this.uow.run(async () => {
      if (!(await this.repo.variantExists(input.variantId))) {
        throw new NotFoundError('Variante não encontrada');
      }
      await this.repo.ensureLevel(input.variantId);
      const onHandAfter = await this.repo.applyDelta(input.variantId, delta);
      if (onHandAfter === null) throw new NegativeStockError();
      await this.repo.insertMovement({
        variantId: input.variantId,
        type: input.type,
        delta,
        onHandAfter,
        reason: input.reason,
        actorId: input.actorId,
      });
    });
    return this.get(input.variantId);
  }

  /**
   * Baixa de um pedido pago: tira do físico o que o dono tinha reservado e encerra a reserva.
   * Recusa se um ajuste deixou o físico abaixo do vendido.
   */
  sell(holder: string, items: readonly StockItem[], by: MovementOrigin): Promise<void> {
    return this.uow.run(async () => {
      for (const { variantId, quantity } of inLockOrder(items)) {
        const onHandAfter = await this.repo.applyDelta(variantId, -quantity);
        if (onHandAfter === null) throw new InsufficientStockError();
        await this.repo.insertMovement({
          variantId,
          type: 'SALE',
          delta: -quantity,
          onHandAfter,
          ...by,
        });
      }
      await this.repo.endReservationsOf(holder, this.clock.now());
    });
  }

  /** Devolve ao físico as unidades de um pedido pago e cancelado antes do envio. */
  restock(items: readonly StockItem[], by: MovementOrigin): Promise<void> {
    return this.uow.run(async () => {
      for (const { variantId, quantity } of inLockOrder(items)) {
        const onHandAfter = await this.repo.applyDelta(variantId, quantity);
        if (onHandAfter === null) throw new Error(`Variante ${variantId} vendida sem saldo`);
        await this.repo.insertMovement({
          variantId,
          type: 'RETURN',
          delta: quantity,
          onHandAfter,
          ...by,
        });
      }
    });
  }

  async get(variantId: string): Promise<StockLevelView> {
    if (!(await this.repo.variantExists(variantId))) {
      throw new NotFoundError('Variante não encontrada');
    }
    const now = this.clock.now();
    const onHand = await this.repo.onHand(variantId);
    const reserved = await this.repo.reserved(variantId, now);
    const available = Math.max(0, onHand - reserved);
    return {
      variantId,
      onHand,
      reserved,
      available,
      status: stockStatus(available),
      movements: await this.repo.recentMovements(variantId, RECENT_MOVEMENTS),
    };
  }

  /** Situação de cada variante para o cliente (sem a quantidade). Exportado pelo módulo. */
  async statusOf(variantIds: string[]): Promise<Map<string, StockStatus>> {
    const available = await this.repo.available([...new Set(variantIds)], this.clock.now());
    return new Map([...available].map(([id, units]) => [id, stockStatus(units)]));
  }
}
