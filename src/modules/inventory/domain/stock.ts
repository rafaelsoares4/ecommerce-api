import { DomainError } from '../../../shared/errors/application-errors';

/**
 * Regras do estoque. TypeScript puro: nada de Nest, Prisma ou infraestrutura.
 * Limites documentados como regra de negócio (ASVS 2.1.3).
 */

/** Uma reserva vale 30 minutos depois da última alteração do carrinho. */
export const RESERVATION_TTL_MS = 30 * 60 * 1000;

/**
 * Teto de uma reserva contínua: renovar o carrinho adia o prazo, mas nunca além de 2 h desde
 * que a reserva começou (OWASP API6:2023).
 */
export const MAX_HOLD_MS = 2 * 60 * 60 * 1000;

/**
 * Reservar de novo menos de 30 min depois de a reserva acabar (vencida, tirada do carrinho ou
 * carrinho esvaziado) continua a mesma reserva contínua, com o mesmo início. Sem isso, tirar e
 * pôr o item zeraria o teto e um script prenderia o estoque para sempre. Depois do teto, o
 * dono espera esses 30 min, e as unidades ficam livres para os outros clientes.
 */
export const HOLD_COOLDOWN_MS = 30 * 60 * 1000;

/** Até quantas unidades disponíveis a vitrine diz "últimas unidades". */
export const LOW_STOCK_THRESHOLD = 3;

/** Teto de um movimento (entrada ou ajuste), contra erro de digitação. */
export const MAX_MOVEMENT_QUANTITY = 100_000;

/** O cliente vê só a situação, nunca a quantidade (não expõe o estoque). */
export type StockStatus = 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';

/** Movimentos que o admin lança. */
export type ManualMovementType = 'RECEIPT' | 'ADJUSTMENT';
/** SALE: baixa de pedido pago. RETURN: volta de pedido pago e cancelado antes do envio. */
export type MovementType = ManualMovementType | 'SALE' | 'RETURN';

/** Unidades de uma variante num pedido. */
export interface StockItem {
  variantId: string;
  quantity: number;
}

/**
 * Ordem única para travar os saldos de várias variantes: dois pedidos com os mesmos itens em
 * ordens diferentes não se travam em ciclo.
 */
export function inLockOrder<T extends StockItem>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => (a.variantId < b.variantId ? -1 : 1));
}

export class InsufficientStockError extends DomainError {
  constructor() {
    super('Estoque insuficiente para esta quantidade');
  }
}

export function stockStatus(available: number): StockStatus {
  if (available <= 0) return 'OUT_OF_STOCK';
  return available <= LOW_STOCK_THRESHOLD ? 'LOW_STOCK' : 'IN_STOCK';
}

/** Donos de reserva: o carrinho do cliente e, depois do checkout, o pedido. */
export function cartHolder(userId: string): string {
  return `cart:${userId}`;
}

export function orderHolder(orderId: string): string {
  return `order:${orderId}`;
}

/**
 * Saldo de uma variante visto por um dono de reserva: o físico, o que os outros donos já
 * prenderam (reservas no prazo) e o que este dono já tem.
 */
export class StockLevel {
  constructor(
    readonly onHand: number,
    readonly reservedByOthers: number,
    readonly heldByThisHolder: number,
  ) {}

  /** Nunca negativo: um ajuste para baixo pode deixar o físico abaixo do já reservado. */
  get availableToHolder(): number {
    return Math.max(0, this.onHand - this.reservedByOthers);
  }

  /**
   * O dono pode ficar com `quantity` unidades? Diminuir o que já tem sempre pode, mesmo se um
   * ajuste deixou o estoque abaixo das reservas; aumentar exige que caiba no disponível.
   */
  assertCanHold(quantity: number): void {
    if (quantity <= this.heldByThisHolder) return;
    if (quantity > this.availableToHolder) throw new InsufficientStockError();
  }
}

/** Variação de saldo de um movimento. Entrada só soma; ajuste soma ou subtrai, nunca zero. */
export function movementDelta(type: ManualMovementType, quantity: number): number {
  if (!Number.isInteger(quantity) || quantity === 0) {
    throw new DomainError('A quantidade do movimento deve ser um inteiro diferente de zero');
  }
  if (Math.abs(quantity) > MAX_MOVEMENT_QUANTITY) {
    throw new DomainError(`Um movimento mexe em no máximo ${MAX_MOVEMENT_QUANTITY} unidades`);
  }
  if (type === 'RECEIPT' && quantity < 0) {
    throw new DomainError('Entrada de estoque só soma; para tirar unidades, use um ajuste');
  }
  return quantity;
}

export class NegativeStockError extends DomainError {
  constructor() {
    super('O ajuste deixaria o estoque negativo');
  }
}

export class HoldLimitReachedError extends DomainError {
  constructor() {
    super('A reserva deste item chegou ao limite de 2 horas; tente de novo em 30 minutos');
  }
}

/** A última reserva do dono para a variante: quando começou e quando acabou ou acaba. */
export interface PreviousHold {
  heldSince: Date;
  expiresAt: Date;
}

/**
 * Início da reserva que o dono está fazendo agora. Recomeça só se não houve reserva nos
 * últimos 30 min; senão continua a anterior, e passar do teto é recusado até a espera acabar.
 */
export function holdStart(previous: PreviousHold | null, now: Date): Date {
  if (!previous || now.getTime() >= previous.expiresAt.getTime() + HOLD_COOLDOWN_MS) return now;
  if (now.getTime() >= previous.heldSince.getTime() + MAX_HOLD_MS) {
    throw new HoldLimitReachedError();
  }
  return previous.heldSince;
}

/** 30 min a partir de agora, limitado ao teto contado do início da reserva. */
export function reservationExpiry(now: Date, heldSince: Date): Date {
  return new Date(Math.min(now.getTime() + RESERVATION_TTL_MS, heldSince.getTime() + MAX_HOLD_MS));
}
