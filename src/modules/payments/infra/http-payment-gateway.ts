import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import type { Env } from '../../../shared/config/env';
import { PaymentGatewayError, type PaymentGateway } from '../application/ports';
import type { GatewayCharge } from '../domain/payment';

const TIMEOUT_MS = 5_000;

const chargeSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  reference: z.string().max(100),
  amountCents: z.number().int().min(0),
  currency: z.string().max(10),
  status: z.enum(['pending', 'paid', 'expired', 'refunded']),
  paidAmountCents: z.number().int().min(0).nullable(),
  pixCode: z.string().min(1).max(1_000),
});

/** Cliente HTTP do gateway. O endereço vem só da configuração. */
@Injectable()
export class HttpPaymentGateway implements PaymentGateway {
  private readonly logger = new Logger('PaymentGateway');

  constructor(private readonly config: ConfigService<Env, true>) {}

  createCharge(input: { reference: string; amountCents: number; expiresAt: Date }) {
    return this.request('POST', '/charges', {
      key: `charge:${input.reference}`,
      body: { ...input, currency: 'BRL' },
    });
  }

  getCharge(id: string) {
    return this.request('GET', `/charges/${encodeURIComponent(id)}`);
  }

  refund(input: { chargeId: string; reference: string; amountCents: number }) {
    return this.request('POST', `/charges/${encodeURIComponent(input.chargeId)}/refund`, {
      key: `refund:${input.reference}`,
      body: { amountCents: input.amountCents },
    });
  }

  private async request(
    method: 'GET' | 'POST',
    path: string,
    write?: { key: string; body: object },
  ): Promise<GatewayCharge> {
    const base: string = this.config.get('PAYMENT_GATEWAY_URL', { infer: true });
    const apiKey: string = this.config.get('PAYMENT_GATEWAY_API_KEY', { infer: true });
    let response: Response;
    let body: unknown;
    try {
      response = await fetch(new URL(path, base), {
        method,
        headers: {
          authorization: `Bearer ${apiKey}`,
          ...(write && { 'content-type': 'application/json', 'idempotency-key': write.key }),
        },
        body: write && JSON.stringify(write.body),
        // Um redirecionamento levaria a chave da API para outro endereço.
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      // Erro pode vir sem JSON (página de um proxy): vale o status. O corpo é descartado.
      if (response.ok) body = await response.json();
      else await response.body?.cancel();
    } catch (error) {
      this.logger.warn(`${method} ${path}: ${error instanceof Error ? error.name : 'erro'}`);
      throw new PaymentGatewayError(true);
    }
    if (!response.ok) {
      this.logger.warn(`${method} ${path}: HTTP ${response.status}`);
      // 401 e 403 são da nossa chave: valem para todas as cobranças, como um gateway fora do ar.
      const outage = response.status >= 500 || [401, 403, 429].includes(response.status);
      throw new PaymentGatewayError(outage);
    }
    const parsed = chargeSchema.safeParse(body);
    if (!parsed.success) {
      this.logger.error(`${method} ${path}: resposta fora do formato combinado`);
      throw new PaymentGatewayError(false);
    }
    return parsed.data;
  }
}
