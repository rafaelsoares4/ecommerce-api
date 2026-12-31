import { DomainError } from '../../../shared/errors/application-errors';

/**
 * Regras da cobrança. TypeScript puro: nada de Nest, Prisma ou infraestrutura.
 * Limites documentados como regra de negócio (ASVS 2.1.3).
 */

/** O Pix vence antes do pedido: quem paga no último minuto ainda é confirmado a tempo. */
export const PIX_MARGIN_MS = 60 * 1000;

/** Intervalo entre as consultas de uma cobrança em aberto, para o caso de o webhook se perder. */
export const CHECK_INTERVAL_MS = 2 * 60 * 1000;

/** Intervalo entre o vencimento do Pix e o do pedido, a última chance de confirmar a tempo. */
const LAST_MINUTE_INTERVAL_MS = 10 * 1000;

/** Quanto depois do vencimento é a última consulta, para o pagamento atrasado e sem aviso. */
const LATE_CHECK_MS = 60 * 60 * 1000;

/**
 * Falhas contadas enquanto o pedido está aberto. As consultas curtas do fim do prazo somariam
 * várias em um minuto, e a espera seguinte, que dobra a cada uma, atrasaria o reembolso.
 */
export const MAX_OPEN_FAILURES = 2;

const FIRST_RETRY_MS = 30 * 1000;
const MAX_RETRY_MS = 60 * 60 * 1000;

export const PAYMENT_STATUSES = [
  'PENDING',
  'PAID',
  'EXPIRED',
  'REFUND_PENDING',
  'REFUNDED',
  'UNDER_REVIEW',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export type RefundReason = 'ORDER_CANCELED' | 'PAYMENT_REFUSED';

/**
 * EXPIRED ainda pode virar pago: a confirmação do banco às vezes chega depois do vencimento, e
 * o dinheiro precisa voltar. UNDER_REVIEW é o que o sistema não resolve sozinho (valor ou
 * referência diferente do que cobramos): nada é confirmado nem devolvido sem uma pessoa olhar.
 */
const TRANSITIONS: Record<PaymentStatus, readonly PaymentStatus[]> = {
  PENDING: ['PAID', 'EXPIRED', 'UNDER_REVIEW'],
  EXPIRED: ['PAID', 'UNDER_REVIEW'],
  PAID: [],
  REFUND_PENDING: ['REFUNDED'],
  REFUNDED: [],
  UNDER_REVIEW: [],
};

/**
 * De onde cada reembolso pode sair. A recusa só vale para o que ainda não foi confirmado: se
 * outra execução confirmou o pedido nesse meio-tempo, devolver daria a mercadoria de graça.
 */
const REFUND_ORIGINS: Record<RefundReason, readonly PaymentStatus[]> = {
  PAYMENT_REFUSED: ['PENDING', 'EXPIRED'],
  ORDER_CANCELED: ['PAID'],
};

export function canTransition(
  from: PaymentStatus,
  to: PaymentStatus,
  refundReason?: RefundReason,
): boolean {
  if (to === 'REFUND_PENDING') {
    return refundReason !== undefined && REFUND_ORIGINS[refundReason].includes(from);
  }
  return TRANSITIONS[from].includes(to);
}

/** Vencimento do Pix de um pedido, ou o motivo de ele não poder mais ser pago. */
export function chargeDeadline(payUntil: Date | null, now: Date): Date {
  if (!payUntil) throw new DomainError('Este pedido não está aguardando pagamento');
  const deadline = new Date(payUntil.getTime() - PIX_MARGIN_MS);
  if (now >= deadline) throw new DomainError('O prazo de pagamento deste pedido acabou');
  return deadline;
}

/** O que cobramos, para conferir com o que o gateway diz. */
export interface Expected {
  id: string;
  amountCents: number;
}

/** O que o gateway diz da cobrança. */
export interface GatewayCharge {
  id: string;
  /** O id da nossa cobrança, que enviamos na criação. */
  reference: string;
  amountCents: number;
  currency: string;
  status: 'pending' | 'paid' | 'expired' | 'refunded';
  /** Quanto entrou de fato; nulo se ainda não foi paga. */
  paidAmountCents: number | null;
  pixCode: string;
}

/** A cobrança do gateway é mesmo a nossa: mesma referência, moeda e valor. */
export function matches(expected: Expected, charge: GatewayCharge): boolean {
  return (
    charge.reference === expected.id &&
    charge.currency === 'BRL' &&
    charge.amountCents === expected.amountCents
  );
}

/** Para onde a cobrança em aberto vai, segundo o gateway; `null` = continua esperando. */
export function outcome(
  expected: Expected,
  charge: GatewayCharge,
): 'PAID' | 'EXPIRED' | 'UNDER_REVIEW' | null {
  if (!matches(expected, charge)) return 'UNDER_REVIEW';
  if (charge.status === 'pending') return null;
  if (charge.status === 'expired') return 'EXPIRED';
  // Devolvida sem termos pedido, ou paga com outro valor: não dá para decidir sozinho.
  if (charge.status === 'refunded' || charge.paidAmountCents !== expected.amountCents) {
    return 'UNDER_REVIEW';
  }
  return 'PAID';
}

/** Espera antes da próxima tentativa: dobra a cada falha seguida, de 30 s até 1 h. */
export function retryDelayMs(failures: number): number {
  return Math.min(FIRST_RETRY_MS * 2 ** Math.min(failures, 10), MAX_RETRY_MS);
}

/** O pedido ainda pode ser confirmado: ele vence `PIX_MARGIN_MS` depois do Pix. */
export function beforeOrderDeadline(expiresAt: Date, now: Date): boolean {
  return now.getTime() < expiresAt.getTime() + PIX_MARGIN_MS;
}

/**
 * Horário da próxima consulta de uma cobrança em aberto. O prazo manda no intervalo, inclusive
 * depois de falhas: sempre há uma consulta no vencimento do Pix e outras curtas até o do pedido.
 * Sem isso, quem pagou a tempo e teve o aviso perdido só seria visto com o pedido já vencido.
 */
export function nextOpenCheck(expiresAt: Date, now: Date, delayMs: number): Date {
  const [time, expiry] = [now.getTime(), expiresAt.getTime()];
  if (time < expiry) {
    return new Date(Math.min(time + Math.min(delayMs, CHECK_INTERVAL_MS), expiry));
  }
  const lastMinute = beforeOrderDeadline(expiresAt, now);
  return new Date(time + (lastMinute ? Math.min(delayMs, LAST_MINUTE_INTERVAL_MS) : delayMs));
}

/**
 * Próxima consulta de uma cobrança que o gateway deu por vencida: o banco pode confirmar com
 * atraso. Consultas curtas até o pedido vencer, uma última 1 h depois do vencimento, e fim (null).
 */
export function nextExpiredCheck(expiresAt: Date, now: Date): Date | null {
  if (beforeOrderDeadline(expiresAt, now)) {
    return nextOpenCheck(expiresAt, now, LAST_MINUTE_INTERVAL_MS);
  }
  const lastCheck = new Date(expiresAt.getTime() + LATE_CHECK_MS);
  return now < lastCheck ? lastCheck : null;
}
