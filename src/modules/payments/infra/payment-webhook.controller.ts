import {
  BadRequestException,
  Controller,
  HttpCode,
  Inject,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RouteConfig } from '@nestjs/platform-fastify';
import type { FastifyRequest } from 'fastify';
import { IgnoreAccessToken } from '../../../shared/auth/require-permissions.decorator';
import type { Env } from '../../../shared/config/env';
import { RAW_BODY } from '../../../shared/http/http-server';
import { CLOCK, type Clock } from '../application/ports';
import { PaymentSettlement } from '../application/payment-settlement';
import { webhookSchema } from './dto/payments.dto';
import { verifiedEventId } from './webhook-signature';

/**
 * Avisos do gateway. Rota pública: quem autentica é a assinatura, conferida sobre o corpo cru
 * antes de interpretá-lo. O 200 só sai com o evento gravado; em qualquer erro o gateway repete.
 */
@Controller('webhooks/payments')
@IgnoreAccessToken()
export class PaymentWebhookController {
  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly settlement: PaymentSettlement,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  @Post()
  @HttpCode(200)
  @RouteConfig(RAW_BODY)
  async receive(@Req() { headers, body }: FastifyRequest) {
    const secrets: string[] = this.config.get('PAYMENT_WEBHOOK_SECRETS', { infer: true });
    const id = Buffer.isBuffer(body)
      ? verifiedEventId(headers, body, secrets, this.clock.now())
      : null;
    if (id === null) throw new UnauthorizedException('Assinatura inválida');

    const event = webhookSchema.safeParse(parseJson(body as Buffer));
    if (!event.success) throw new BadRequestException('Evento fora do formato');
    const { type, data } = event.data;
    await this.settlement.receive({ id, type, ...data });
    return { received: true };
  }
}

function parseJson(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    return undefined;
  }
}
