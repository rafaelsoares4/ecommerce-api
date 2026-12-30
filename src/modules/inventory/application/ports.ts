import type { MovementType } from '../domain/stock';

/**
 * Portas do estoque: o que os casos de uso precisam da infraestrutura. A implementação
 * (Prisma) mora em `infra/`; o inventory.module.ts liga uma à outra.
 */

export interface Reservation {
  variantId: string;
  quantity: number;
  expiresAt: Date;
}

/** Reserva com o início da reserva contínua, de onde conta o teto de 2 h. */
export interface HeldReservation extends Reservation {
  heldSince: Date;
}

export interface Movement {
  id: string;
  type: MovementType;
  delta: number;
  onHandAfter: number;
  reason: string;
  actorId: string;
  createdAt: Date;
}

export interface NewMovement {
  variantId: string;
  type: MovementType;
  delta: number;
  onHandAfter: number;
  reason: string;
  actorId: string;
}

export interface InventoryRepository {
  variantExists(variantId: string): Promise<boolean>;
  /** Cria a linha do saldo com zero, se ainda não existe. */
  ensureLevel(variantId: string): Promise<void>;
  /** Trava a linha do saldo até o fim da transação e devolve o físico; null se não existe. */
  lockLevel(variantId: string): Promise<number | null>;
  /**
   * Soma `delta` ao físico só se o resultado não ficar negativo, num UPDATE condicional
   * atômico. Devolve o saldo novo, ou null se não coube.
   */
  applyDelta(variantId: string, delta: number): Promise<number | null>;
  insertMovement(movement: NewMovement): Promise<void>;
  recentMovements(variantId: string, limit: number): Promise<Movement[]>;
  onHand(variantId: string): Promise<number>;

  /** Soma das reservas no prazo desta variante, sem as do dono `exceptHolder`. */
  reservedByOthers(variantId: string, exceptHolder: string, now: Date): Promise<number>;
  /** Reserva deste dono para esta variante, vencida ou não (null se não há linha). */
  findReservation(holder: string, variantId: string): Promise<HeldReservation | null>;
  upsertReservation(holder: string, reservation: HeldReservation): Promise<void>;
  /**
   * Encerra a reserva agora (`expires_at` passa a `now`, se ainda não venceu) sem apagar a
   * linha: o início dela continua valendo para o teto durante a espera.
   */
  endReservation(holder: string, variantId: string, now: Date): Promise<void>;
  endReservationsOf(holder: string, now: Date): Promise<void>;
  /** Apaga as reservas que acabaram até `before`. */
  deleteReservationsEndedBefore(before: Date): Promise<number>;
  activeReservationsOf(holder: string, now: Date): Promise<Reservation[]>;

  /** Físico menos as reservas no prazo, por variante. Variante sem saldo vem com 0. */
  available(variantIds: string[], now: Date): Promise<Map<string, number>>;
  /** Total reservado no prazo de uma variante. */
  reserved(variantId: string, now: Date): Promise<number>;
}

/** Transação que pode atravessar módulos (ver shared/database/transactions.ts). */
export interface UnitOfWork {
  run<T>(work: () => Promise<T>): Promise<T>;
}

export interface Clock {
  now(): Date;
}

export const INVENTORY_REPOSITORY = Symbol('InventoryRepository');
export const UNIT_OF_WORK = Symbol('UnitOfWork');
export const CLOCK = Symbol('Clock');
