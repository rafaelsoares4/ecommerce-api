import type Redis from 'ioredis';
import type { PrismaService } from '../../shared/database/prisma.service';
import { HealthService, PROBE_TIMEOUT_MS } from './health.service';

type Behavior = 'up' | 'fails' | 'hangs';

function respond(behavior: Behavior, value: unknown): Promise<unknown> {
  if (behavior === 'up') return Promise.resolve(value);
  if (behavior === 'fails') return Promise.reject(new Error('connection refused'));
  return new Promise(() => undefined);
}

function makeService(options: { database: Behavior; redis: Behavior }): HealthService {
  const prisma = {
    $queryRaw: () => respond(options.database, [{ '?column?': 1 }]),
  } as unknown as PrismaService;
  const redis = {
    ping: () => respond(options.redis, 'PONG'),
  } as unknown as Redis;

  return new HealthService(prisma, redis);
}

describe('HealthService', () => {
  it('responde ok quando banco e Redis estão no ar', async () => {
    const report = await makeService({ database: 'up', redis: 'up' }).check();

    expect(report).toEqual({ status: 'ok', checks: { database: 'up', redis: 'up' } });
  });

  it('responde error e aponta o banco quando ele cai', async () => {
    const report = await makeService({ database: 'fails', redis: 'up' }).check();

    expect(report).toEqual({ status: 'error', checks: { database: 'down', redis: 'up' } });
  });

  it('responde error e aponta o Redis quando ele cai', async () => {
    const report = await makeService({ database: 'up', redis: 'fails' }).check();

    expect(report).toEqual({ status: 'error', checks: { database: 'up', redis: 'down' } });
  });

  it('marca como down a dependência que não responde dentro do limite', async () => {
    jest.useFakeTimers();
    try {
      const pending = makeService({ database: 'up', redis: 'hangs' }).check();
      await jest.advanceTimersByTimeAsync(PROBE_TIMEOUT_MS);

      await expect(pending).resolves.toEqual({
        status: 'error',
        checks: { database: 'up', redis: 'down' },
      });
    } finally {
      jest.useRealTimers();
    }
  });
});
