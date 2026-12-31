import { Inject, Injectable } from '@nestjs/common';
import { matches } from '../domain/payment';
import {
  PAYMENT_GATEWAY,
  PAYMENT_REPOSITORY,
  PaymentGatewayError,
  type Payment,
  type PaymentGateway,
  type PaymentRepository,
} from './ports';

/**
 * Cria no gateway a cobrança que já está gravada aqui. A linha vem antes da chamada: se a
 * resposta se perde, repetir com a mesma referência devolve a mesma cobrança.
 */
@Injectable()
export class ChargeRegistration {
  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: PaymentRepository,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
  ) {}

  async register({ id, amountCents, expiresAt }: Payment): Promise<void> {
    const charge = await this.gateway.createCharge({ reference: id, amountCents, expiresAt });
    // Nunca mostrar ao cliente um código que cobra outro valor.
    if (!matches({ id, amountCents }, charge)) throw new PaymentGatewayError(false);
    await this.payments.saveCharge(id, charge);
  }
}
