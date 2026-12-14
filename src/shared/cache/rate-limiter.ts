import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { TooManyRequestsError } from '../errors/application-errors';
import { REDIS } from './redis.token';

export interface RateLimit {
  /** Prefixo da chave no Redis: `ratelimit:<name>:<id>`. */
  name: string;
  max: number;
  windowSeconds: number;
  message: string;
}

/**
 * Janela fixa no Redis: INCR + EXPIRE NX numa MULTI (atômico). Falha fechado: com o Redis fora
 * do ar o comando estoura o commandTimeout e a requisição falha, em vez de liberar tentativas
 * sem limite numa rota de segurança.
 */
@Injectable()
export class RateLimiter {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  /** Conta uma tentativa; lança 429 quando passa do limite da janela. */
  async hit(limit: RateLimit, id: string): Promise<void> {
    const key = this.key(limit, id);
    const results = await this.redis
      .multi()
      .incr(key)
      .expire(key, limit.windowSeconds, 'NX')
      .ttl(key)
      .exec();
    if (!results) throw new Error('Rate limit: transação do Redis abortada');
    for (const [error] of results) if (error) throw error;

    const count = Number(results[0][1]);
    const ttl = Number(results[2][1]);
    if (count > limit.max) {
      throw new TooManyRequestsError(limit.message, ttl > 0 ? ttl : limit.windowSeconds);
    }
  }

  /** Zera o contador (ex.: login bem-sucedido zera as falhas daquele email). */
  async reset(limit: RateLimit, id: string): Promise<void> {
    await this.redis.del(this.key(limit, id));
  }

  private key(limit: RateLimit, id: string): string {
    return `ratelimit:${limit.name}:${id}`;
  }
}
