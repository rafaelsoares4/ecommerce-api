import type Redis from 'ioredis';
import { TooManyRequestsError } from '../errors/application-errors';
import { RateLimiter, type RateLimit } from './rate-limiter';

const LIMIT: RateLimit = { name: 'teste', max: 2, windowSeconds: 60, message: 'Muitas tentativas' };

/** O `exec()` de uma MULTI com INCR, EXPIRE e TTL, nesta ordem. */
type ExecResult = [Error | null, unknown][] | null;

function limiterWith(result: ExecResult): RateLimiter {
  const multi = {
    incr: () => multi,
    expire: () => multi,
    ttl: () => multi,
    exec: () => Promise.resolve(result),
  };
  return new RateLimiter({ multi: () => multi } as unknown as Redis);
}

const counted = (count: number, ttl = 30): ExecResult => [
  [null, count],
  [null, 1],
  [null, ttl],
];

describe('RateLimiter.hit', () => {
  it('libera até o máximo e recusa a tentativa seguinte, com o tempo que falta', async () => {
    await expect(limiterWith(counted(2)).hit(LIMIT, 'x')).resolves.toBeUndefined();

    const error: unknown = await limiterWith(counted(3))
      .hit(LIMIT, 'x')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TooManyRequestsError);
    expect((error as TooManyRequestsError).retryAfterSeconds).toBe(30);
  });

  it('falha fechado: com a MULTI abortada (exec devolve null), a tentativa não passa', async () => {
    await expect(limiterWith(null).hit(LIMIT, 'x')).rejects.toThrow('abortada');
  });

  it('falha fechado: com erro num dos comandos, a tentativa não passa', async () => {
    const failure = new Error('comando recusado');
    const partial: ExecResult = [
      [null, 1],
      [failure, null],
      [null, 30],
    ];
    await expect(limiterWith(partial).hit(LIMIT, 'x')).rejects.toBe(failure);
  });
});
