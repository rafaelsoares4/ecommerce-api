import { Money } from '../../shared/money/money';
import { shippingCost } from './shipping-rules';

describe('shippingCost', () => {
  const policy = { defaultCents: 1990, freeAboveCents: 29900 };

  it('cobra o valor da UF, ou o padrão se a UF não tem valor', () => {
    expect(shippingCost(Money.fromCents(100), 1200, policy).cents).toBe(1200);
    expect(shippingCost(Money.fromCents(100), null, policy).cents).toBe(1990);
  });

  it('UF com valor zero é frete zero, não o padrão', () => {
    expect(shippingCost(Money.fromCents(100), 0, policy).cents).toBe(0);
  });

  it('é grátis a partir do mínimo, em qualquer UF', () => {
    expect(shippingCost(Money.fromCents(29899), 1200, policy).cents).toBe(1200);
    expect(shippingCost(Money.fromCents(29900), 1200, policy).cents).toBe(0);
  });
});
