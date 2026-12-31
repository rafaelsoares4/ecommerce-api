import type { CancelReason, OrderStatus } from '../domain/order';

export { CLOCK, UNIT_OF_WORK } from '../../../shared/application/ports';
export type { Clock, UnitOfWork } from '../../../shared/application/ports';

export interface OrderAddress {
  recipient: string;
  zipCode: string;
  street: string;
  number: string;
  complement: string | null;
  district: string;
  city: string;
  state: string;
}

export interface OrderItem {
  variantId: string;
  sku: string;
  productName: string;
  selection: Record<string, string>;
  unitPriceCents: number;
  quantity: number;
}

export interface StatusChange {
  from: OrderStatus | null;
  to: OrderStatus;
  /** null = o sistema (pagamento confirmado, prazo vencido). */
  actorId: string | null;
  at: Date;
}

export interface OrderSummary {
  id: string;
  userId: string;
  status: OrderStatus;
  totalCents: number;
  expiresAt: Date;
  paidAt: Date | null;
  refundedAt: Date | null;
  cancelReason: CancelReason | null;
  createdAt: Date;
}

export interface Order extends OrderSummary {
  subtotalCents: number;
  shippingCents: number;
  address: OrderAddress;
  items: OrderItem[];
  history: StatusChange[];
}

/** O que uma mudança de status precisa ler. */
export interface OrderForChange {
  id: string;
  userId: string;
  status: OrderStatus;
  expiresAt: Date;
  paidAt: Date | null;
  refundedAt: Date | null;
  items: { variantId: string; quantity: number }[];
}

export interface NewOrder {
  userId: string;
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  address: OrderAddress;
  items: OrderItem[];
  expiresAt: Date;
  idempotencyKey: string;
  requestHash: string;
}

/** O que muda numa transição, junto com a linha do histórico. */
export interface StatusUpdate {
  from: OrderStatus;
  to: OrderStatus;
  actorId: string | null;
  paidAt?: Date;
  cancelReason?: CancelReason;
}

export interface OrderPage {
  items: OrderSummary[];
  nextCursor: string | null;
}

export interface OrderRepository {
  /** Grava o pedido, os itens e a primeira linha do histórico; devolve o id. */
  insert(order: NewOrder): Promise<string>;
  findByKey(userId: string, key: string): Promise<{ id: string; requestHash: string } | null>;
  /** Pedidos do cliente aguardando pagamento e no prazo. */
  countPending(userId: string, now: Date): Promise<number>;
  /** Trava a linha do pedido até o fim da transação; false se não existe (ou não é do dono). */
  lock(id: string, ownerId?: string): Promise<boolean>;
  /** Dentro da transação, depois do `lock`: uma relação só, porque a conexão é uma. */
  findForChange(id: string): Promise<OrderForChange | null>;
  updateStatus(id: string, change: StatusUpdate): Promise<void>;
  markRefunded(id: string, at: Date): Promise<void>;
  /** Com `ownerId`, só encontra o pedido desse cliente. */
  find(id: string, ownerId?: string): Promise<Order | null>;
  list(filter: {
    ownerId?: string;
    status?: OrderStatus;
    cursor?: string;
    limit: number;
  }): Promise<OrderPage>;
  /** Pedidos aguardando pagamento com o prazo vencido, do mais antigo para o mais novo. */
  findExpired(now: Date, limit: number): Promise<string[]>;
}

export const ORDER_REPOSITORY = Symbol('OrderRepository');
