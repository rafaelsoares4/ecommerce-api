import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../shared/config/env';
import { NotFoundError } from '../../shared/errors/application-errors';
import type { Money } from '../../shared/money/money';
import { shippingCost, type ShippingPolicy } from './shipping-rules';
import { ShippingRepository, type ShippingRate } from './shipping.repository';

@Injectable()
export class ShippingService {
  private readonly policy: ShippingPolicy;

  constructor(
    private readonly rates: ShippingRepository,
    config: ConfigService<Env, true>,
  ) {
    this.policy = {
      defaultCents: config.get('SHIPPING_DEFAULT_CENTS', { infer: true }),
      freeAboveCents: config.get('SHIPPING_FREE_ABOVE_CENTS', { infer: true }),
    };
  }

  /** Frete de um pedido para a UF. Exportado: o checkout calcula por aqui. */
  async quote(state: string, subtotal: Money): Promise<Money> {
    return shippingCost(subtotal, await this.rates.findPrice(state), this.policy);
  }

  async list() {
    return { ...this.policy, items: await this.rates.list() };
  }

  set(state: string, priceCents: number): Promise<ShippingRate> {
    return this.rates.set(state, priceCents);
  }

  /** Sem valor próprio, a UF volta a pagar o padrão. */
  async remove(state: string): Promise<void> {
    if (!(await this.rates.remove(state))) throw new NotFoundError('UF sem valor cadastrado');
  }
}
