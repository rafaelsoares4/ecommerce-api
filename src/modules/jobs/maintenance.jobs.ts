import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue, Worker, type Job } from 'bullmq';
import Redis from 'ioredis';
import { inspect } from 'node:util';
import type { Env } from '../../shared/config/env';
import { StockReservations } from '../inventory/application/stock-reservations';
import { OrderLifecycle } from '../orders/application/order-lifecycle';
import { PaymentSettlement } from '../payments/application/payment-settlement';

export const MAINTENANCE_QUEUE = 'maintenance';

/** Intervalo de cada job, em ms. */
const SCHEDULE = {
  'cancel-expired-orders': 60_000,
  'delete-ended-reservations': 10 * 60_000,
  'settle-payments': 5_000,
} as const;
export type MaintenanceJob = keyof typeof SCHEDULE;

/**
 * Jobs periódicos. O Redis só guarda o agendamento, refeito a cada conexão: o que vence está no
 * Postgres, então perder a fila não perde pedido. Um job pode rodar duas vezes (worker que cai
 * no meio), por isso os casos de uso são idempotentes.
 */
@Injectable()
export class MaintenanceJobs implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Jobs');
  private redis?: Redis;
  private queue?: Queue;
  private worker?: Worker;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly orders: OrderLifecycle,
    private readonly reservations: StockReservations,
    private readonly payments: PaymentSettlement,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.get('JOBS_ENABLED', { infer: true })) return;
    const url: string = this.config.get('REDIS_URL', { infer: true });
    // Conexão própria (o worker ainda abre uma cópia dela, para os comandos que bloqueiam): o
    // cliente compartilhado corta comandos em 1 s. O maxRetriesPerRequest null é exigência do
    // BullMQ.
    const connection = new Redis(url, { maxRetriesPerRequest: null, disconnectTimeout: 500 });
    this.redis = connection;
    const onError = (error: Error) => this.logger.warn(`Fila indisponível: ${error.message}`);

    this.queue = new Queue(MAINTENANCE_QUEUE, { connection }).on('error', onError);
    this.worker = new Worker(MAINTENANCE_QUEUE, (job) => this.run(job), { connection })
      .on('error', onError)
      .on('failed', (job, error) => {
        this.logger.error(`Job ${job?.name ?? '?'} falhou: ${error.message}`, error.stack);
        // O stack de um AggregateError não traz os erros de dentro.
        const inner: unknown[] = error instanceof AggregateError ? error.errors : [];
        for (const item of inner) this.logger.error(inspect(item));
      });
    // A cada conexão pronta, não só na subida: um Redis que voltou vazio perdeu o agendamento.
    // Com o Redis fora do ar, a API sobe e os jobs entram quando ele voltar.
    const queue = this.queue;
    connection.on('ready', () => void this.schedule(queue).catch(onError));
  }

  async onModuleDestroy(): Promise<void> {
    // O worker primeiro: espera o job em curso, que ainda usa o banco. Com o Redis fora do ar, o
    // fechamento normal esperaria a reconexão para sempre; aí ele é forçado.
    const redisUp = this.redis?.status === 'ready';
    await this.worker?.close(!redisUp);
    await this.queue?.close();
    // O BullMQ não fecha a conexão que recebe pronta.
    if (redisUp) await this.redis?.quit();
    else this.redis?.disconnect();
  }

  /** O id fixo faz o upsert atualizar o agendamento em vez de criar outro por instância. */
  private async schedule(queue: Queue): Promise<void> {
    for (const [name, every] of Object.entries(SCHEDULE)) {
      await queue.upsertJobScheduler(
        name,
        { every },
        { name, opts: { removeOnComplete: { count: 20 }, removeOnFail: { count: 100 } } },
      );
    }
  }

  private async run(job: Job): Promise<number> {
    switch (job.name as MaintenanceJob) {
      case 'cancel-expired-orders': {
        const canceled = await this.orders.cancelExpired();
        if (canceled > 0) this.logger.log(`${canceled} pedidos vencidos cancelados`);
        return canceled;
      }
      case 'delete-ended-reservations':
        return this.reservations.releaseExpired();
      case 'settle-payments':
        return this.payments.run();
      default:
        throw new Error(`Job desconhecido: ${job.name}`);
    }
  }
}
