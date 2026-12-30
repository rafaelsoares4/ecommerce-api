import { Money } from '../../shared/money/money';

/** Teto do frete de uma UF, contra erro de digitação (R$ 10.000). */
export const MAX_SHIPPING_CENTS = 1_000_000;

export interface ShippingPolicy {
  /** Valor das UFs sem linha na tabela. */
  defaultCents: number;
  /** Subtotal a partir do qual o frete é grátis em qualquer UF. */
  freeAboveCents: number;
}

/** Grátis a partir do mínimo; senão o valor da UF; senão o padrão. */
export function shippingCost(
  subtotal: Money,
  stateRateCents: number | null,
  policy: ShippingPolicy,
): Money {
  if (subtotal.cents >= policy.freeAboveCents) return Money.zero();
  return Money.fromCents(stateRateCents ?? policy.defaultCents);
}
