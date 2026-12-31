import { UnavailableError } from '../../../shared/errors/application-errors';
import type { GatewayCharge, PaymentStatus, RefundReason } from '../domain/payment';

export { CLOCK, UNIT_OF_WORK } from '../../../shared/application/ports';
export type { Clock, UnitOfWork } from '../../../shared/application/ports';

export interface Payment {
  id: string;
  orderId: string;
  status: PaymentStatus;
  amountCents: number;
  gatewayChargeId: string | null;
  pixCode: string | null;
  expiresAt: Date;
  paidAt: Date | null;
  refundReason: RefundReason | null;
  refundedAt: Date | null;
  nextCheckAt: Date | null;
  attempts: number;
  createdAt: Date;
}

export interface NewPayment {
  orderId: string;
  amountCents: number;
  expiresAt: Date;
  nextCheckAt: Date;
}

export interface PaymentChange {
  status: PaymentStatus;
  paidAt?: Date;
  refundReason?: RefundReason;
  refundedAt?: Date;
  /** Nulo encerra o acompanhamento; ausente, não muda. */
  nextCheckAt?: Date | null;
}

/** Aviso do gateway, já com a assinatura conferida. */
export interface GatewayEvent {
  id: string;
  type: string;
  chargeId: string;
  reference: string;
}

export interface PaymentRepository {
  /** Cria a cobrança do pedido, se ainda não há uma; com envios simultâneos, só um cria. */
  insertOnce(payment: NewPayment): Promise<void>;
  find(id: string): Promise<Payment | null>;
  findByOrder(orderId: string): Promise<Payment | null>;
  /** Trava a linha até o fim da transação e devolve o estado atual. */
  lock(id: string): Promise<Payment | null>;
  /** Guarda o que o gateway criou; sem efeito se já estava guardado. */
  saveCharge(id: string, charge: { id: string; pixCode: string }): Promise<void>;
  update(id: string, change: PaymentChange): Promise<void>;
  /** Marca a próxima consulta, a não ser que um webhook a tenha adiantado nesse meio-tempo. */
  reschedule(payment: Payment, next: { nextCheckAt: Date | null; attempts: number }): Promise<void>;
  /** Cobranças à espera do gateway com a consulta na hora, da mais atrasada para a mais nova. */
  findDue(now: Date, limit: number): Promise<string[]>;
  /** Cobranças pagas de pedidos cancelados. */
  findPaidOfCanceledOrders(limit: number): Promise<string[]>;
  /** Grava o evento; false se ele já tinha chegado. */
  insertEvent(event: GatewayEvent, paymentId: string | null): Promise<boolean>;
  /** Adianta a consulta para `now`, se a cobrança ainda espera algo do gateway. */
  wake(id: string, now: Date): Promise<void>;
  list(filter: { status?: PaymentStatus; cursor?: string; limit: number }): Promise<{
    items: Payment[];
    nextCursor: string | null;
  }>;
}

/** Toda escrita leva uma chave de idempotência: repetir depois de um timeout não cobra de novo. */
export interface PaymentGateway {
  createCharge(input: {
    reference: string;
    amountCents: number;
    expiresAt: Date;
  }): Promise<GatewayCharge>;
  getCharge(id: string): Promise<GatewayCharge>;
  /** Devolve o valor inteiro. */
  refund(input: {
    chargeId: string;
    reference: string;
    amountCents: number;
  }): Promise<GatewayCharge>;
}

/** O gateway não atendeu. A mensagem é a que o cliente vê; o detalhe fica no log. */
export class PaymentGatewayError extends UnavailableError {
  constructor(
    /** true = fora do ar ou lento, vale para qualquer cobrança; false = recusou só esta. */
    readonly outage: boolean,
  ) {
    super('O pagamento está indisponível agora; tente de novo em instantes');
  }
}

export const PAYMENT_REPOSITORY = Symbol('PaymentRepository');
export const PAYMENT_GATEWAY = Symbol('PaymentGateway');
