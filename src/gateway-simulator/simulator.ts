import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';

/**
 * Gateway de pagamento de mentira, para desenvolvimento e testes. É outro programa: não importa
 * nada da API, nem a API dele. O contrato (rotas, assinatura do webhook) está repetido dos dois
 * lados de propósito, como seria com um fornecedor real.
 *
 * Guarda tudo em memória. As rotas `/simulator` fazem o papel do mundo de fora (o cliente que
 * paga, a rede que falha) e não têm autenticação: nunca expor este programa.
 */

export interface SimulatorOptions {
  apiKey: string;
  webhookUrl: string;
  webhookSecret: string;
  /** Espera entre as tentativas de entregar um aviso; o tamanho da lista é o número delas. */
  webhookRetryMs?: number[];
}

type Status = 'pending' | 'paid' | 'expired' | 'refunded';

interface Charge {
  id: string;
  reference: string;
  amountCents: number;
  currency: string;
  status: Status;
  paidAmountCents: number | null;
  pixCode: string;
  expiresAt: string;
}

const faultsSchema = z.strictObject({
  /** Próximas N chamadas da API respondem 500, sem efeito. */
  failNext: z.number().int().min(0).default(0),
  /** Próximas N chamadas têm efeito, mas a resposta se perde (500): o caso do timeout. */
  loseNextResponses: z.number().int().min(0).default(0),
  /** Atraso de toda chamada da API. */
  delayMs: z.number().int().min(0).max(60_000).default(0),
  /** Quantas vezes cada aviso é entregue; 0 = todos se perdem. */
  webhookCopies: z.number().int().min(0).max(10).default(1),
});
export type Faults = z.input<typeof faultsSchema>;

const newChargeSchema = z.object({
  reference: z.string().min(1).max(100),
  amountCents: z.number().int().positive(),
  currency: z.literal('BRL'),
  expiresAt: z.iso.datetime(),
});
const refundSchema = z.object({ amountCents: z.number().int().positive() });
const paySchema = z.strictObject({
  pixCode: z.string(),
  /** Paga outro valor, o que um Pix real não deixaria. */
  amountCents: z.number().int().positive().optional(),
  /** Aceita o pagamento mesmo vencido, como um banco que confirma com atraso. */
  late: z.boolean().default(false),
});

export class GatewaySimulator {
  private readonly charges = new Map<string, Charge>();
  /** Idempotency-Key → corpo da primeira chamada e a cobrança que ela criou ou mudou. */
  private readonly keys = new Map<string, { hash: string; chargeId: string }>();
  private readonly deliveries = new Set<Promise<void>>();
  private readonly stopping = new AbortController();
  private faults = faultsSchema.parse({});
  private readonly server: FastifyInstance;

  constructor(private readonly options: SimulatorOptions) {
    this.server = Fastify();
    this.routes();
  }

  /** Sobe só na máquina local; porta 0 = uma livre. Devolve o endereço. */
  listen(port = 0): Promise<string> {
    return this.server.listen({ port, host: '127.0.0.1' });
  }

  async close(): Promise<void> {
    this.stopping.abort();
    await this.settled();
    await this.server.close();
  }

  setFaults(faults: Faults): void {
    this.faults = faultsSchema.parse(faults);
  }

  /** O cliente paga o Pix. Devolve a cobrança, ou o motivo de não dar. */
  pay(input: z.input<typeof paySchema>): Charge | string {
    const { pixCode, amountCents, late } = paySchema.parse(input);
    const charge = [...this.charges.values()].find((c) => c.pixCode === pixCode);
    if (!charge) return 'Código Pix desconhecido';
    this.expireIfDue(charge);
    const payable = charge.status === 'pending' || (late && charge.status === 'expired');
    if (!payable) return `Cobrança ${charge.status}`;
    charge.status = 'paid';
    charge.paidAmountCents = amountCents ?? charge.amountCents;
    this.notify('charge.paid', charge);
    return charge;
  }

  charge(id: string): Charge | undefined {
    const charge = this.charges.get(id);
    if (charge) this.expireIfDue(charge);
    return charge;
  }

  /** Quantas cobranças foram criadas para uma referência: mais de uma é cobrança repetida. */
  countOf(reference: string): number {
    return [...this.charges.values()].filter((c) => c.reference === reference).length;
  }

  /** Espera terminarem as entregas de avisos em curso. */
  async settled(): Promise<void> {
    while (this.deliveries.size > 0) await Promise.all(this.deliveries);
  }

  private routes(): void {
    const { server } = this;
    void server.register((api, _options, done) => {
      api.addHook('onRequest', async (request, reply) => {
        if (!sameText(request.headers.authorization ?? '', `Bearer ${this.options.apiKey}`)) {
          return reply.status(401).send({ message: 'Chave inválida' });
        }
        if (this.faults.delayMs > 0) await sleep(this.faults.delayMs);
        if (this.faults.failNext > 0) {
          this.faults.failNext--;
          return reply.status(500).send({ message: 'Falha simulada' });
        }
      });

      api.post('/charges', (request, reply) => {
        const input = newChargeSchema.safeParse(request.body);
        if (!input.success) return reply.status(400).send({ message: 'Cobrança inválida' });
        return this.once(request.headers, request.body, reply, () => {
          if (new Date(input.data.expiresAt) <= new Date()) return 'Vencimento no passado';
          const id = `ch_${randomUUID()}`;
          const charge: Charge = {
            ...input.data,
            id,
            status: 'pending',
            paidAmountCents: null,
            pixCode: `PIX-SIMULADO-${randomUUID()}`,
          };
          this.charges.set(id, charge);
          return charge;
        });
      });

      api.get<{ Params: { id: string } }>('/charges/:id', (request, reply) => {
        const charge = this.charge(request.params.id);
        if (!charge) return reply.status(404).send({ message: 'Cobrança não encontrada' });
        return this.answer(reply, charge);
      });

      api.post<{ Params: { id: string } }>('/charges/:id/refund', (request, reply) => {
        const input = refundSchema.safeParse(request.body);
        const charge = this.charge(request.params.id);
        if (!charge) return reply.status(404).send({ message: 'Cobrança não encontrada' });
        if (!input.success) return reply.status(400).send({ message: 'Reembolso inválido' });
        return this.once(request.headers, request.body, reply, () => {
          if (charge.status !== 'paid') return `Cobrança ${charge.status}`;
          if (input.data.amountCents !== charge.paidAmountCents) return 'Só reembolso total';
          charge.status = 'refunded';
          this.notify('charge.refunded', charge);
          return charge;
        });
      });
      done();
    });

    server.post('/simulator/pay', (request, reply) => {
      const input = paySchema.safeParse(request.body);
      if (!input.success) return reply.status(400).send({ message: z.prettifyError(input.error) });
      const result = this.pay(input.data);
      if (typeof result === 'string') return reply.status(422).send({ message: result });
      return reply.send(result);
    });

    server.put('/simulator/faults', (request, reply) => {
      const input = faultsSchema.safeParse(request.body);
      if (!input.success) return reply.status(400).send({ message: z.prettifyError(input.error) });
      this.faults = input.data;
      return reply.send(this.faults);
    });
  }

  /** Executa uma vez por Idempotency-Key; repetir com o mesmo corpo devolve a mesma cobrança. */
  private once(
    headers: Record<string, unknown>,
    body: unknown,
    reply: FastifyReply,
    work: () => Charge | string,
  ) {
    const key = headers['idempotency-key'];
    if (typeof key !== 'string') {
      return reply.status(400).send({ message: 'Falta a Idempotency-Key' });
    }
    const hash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
    const previous = this.keys.get(key);
    if (previous && previous.hash !== hash) {
      return reply.status(422).send({ message: 'Idempotency-Key usada com outro corpo' });
    }
    if (previous) return this.answer(reply, this.charge(previous.chargeId) as Charge);
    const result = work();
    if (typeof result === 'string') return reply.status(422).send({ message: result });
    this.keys.set(key, { hash, chargeId: result.id });
    return this.answer(reply, result);
  }

  private answer(reply: FastifyReply, charge: Charge) {
    if (this.faults.loseNextResponses > 0) {
      this.faults.loseNextResponses--;
      return reply.status(500).send({ message: 'Resposta perdida (simulação)' });
    }
    return reply.send(charge);
  }

  private expireIfDue(charge: Charge): void {
    if (charge.status === 'pending' && new Date(charge.expiresAt) <= new Date()) {
      charge.status = 'expired';
    }
  }

  private notify(type: string, { id, reference }: Charge): void {
    const eventId = `evt_${randomUUID()}`;
    const body = JSON.stringify({ type, data: { chargeId: id, reference } });
    for (let copy = 0; copy < this.faults.webhookCopies; copy++) {
      const delivery = this.deliver(eventId, body)
        .catch(() => undefined)
        .finally(() => this.deliveries.delete(delivery));
      this.deliveries.add(delivery);
    }
  }

  /** Tenta até receber 2xx. Cada tentativa tem horário e assinatura novos, com o mesmo id. */
  private async deliver(eventId: string, body: string): Promise<void> {
    const waits = this.options.webhookRetryMs ?? [0, 1_000, 5_000, 30_000];
    for (const wait of waits) {
      await sleep(wait, undefined, { signal: this.stopping.signal });
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = createHmac('sha256', this.options.webhookSecret)
        .update(`${eventId}.${timestamp}.${body}`)
        .digest('base64');
      const delivered = await fetch(this.options.webhookUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'webhook-id': eventId,
          'webhook-timestamp': String(timestamp),
          'webhook-signature': `v1,${signature}`,
        },
        body,
        signal: AbortSignal.any([this.stopping.signal, AbortSignal.timeout(5_000)]),
      }).then(
        (response) => response.ok,
        () => false,
      );
      if (delivered) return;
    }
  }
}

function sameText(a: string, b: string): boolean {
  const digest = (text: string) => createHash('sha256').update(text).digest();
  return timingSafeEqual(digest(a), digest(b));
}
