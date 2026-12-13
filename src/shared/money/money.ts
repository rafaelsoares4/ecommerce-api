import { DomainError } from '../errors/application-errors';

/** Valor monetário em centavos inteiros (BRL). Nunca use float para dinheiro. */
export class Money {
  private constructor(readonly cents: number) {}

  static fromCents(cents: number): Money {
    if (!Number.isSafeInteger(cents) || cents < 0) {
      throw new DomainError(`Valor monetário inválido: ${cents}`);
    }
    return new Money(cents);
  }

  static zero(): Money {
    return new Money(0);
  }

  static min(values: Money[]): Money | null {
    return values.reduce<Money | null>(
      (lowest, v) => (!lowest || v.cents < lowest.cents ? v : lowest),
      null,
    );
  }

  add(other: Money): Money {
    return Money.fromCents(this.cents + other.cents);
  }

  multiply(quantity: number): Money {
    if (!Number.isSafeInteger(quantity) || quantity < 0) {
      throw new DomainError(`Quantidade inválida: ${quantity}`);
    }
    return Money.fromCents(this.cents * quantity);
  }

  equals(other: Money): boolean {
    return this.cents === other.cents;
  }
}
