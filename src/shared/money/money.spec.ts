import { DomainError } from '../errors/application-errors';
import { Money } from './money';

describe('Money', () => {
  it('soma e multiplica em centavos, sem erro de ponto flutuante', () => {
    const price = Money.fromCents(10).add(Money.fromCents(20));

    expect(price.cents).toBe(30);
    expect(Money.fromCents(1999).multiply(3).cents).toBe(5997);
  });

  it.each([-1, 10.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])('recusa %p centavos', (cents) => {
    expect(() => Money.fromCents(cents)).toThrow(DomainError);
  });

  it('recusa quantidade negativa ou fracionada', () => {
    expect(() => Money.fromCents(100).multiply(-1)).toThrow(DomainError);
    expect(() => Money.fromCents(100).multiply(1.5)).toThrow(DomainError);
  });

  it('acha o menor valor, ou null numa lista vazia', () => {
    expect(
      Money.min([Money.fromCents(500), Money.fromCents(300), Money.fromCents(900)])?.cents,
    ).toBe(300);
    expect(Money.min([])).toBeNull();
  });
});
