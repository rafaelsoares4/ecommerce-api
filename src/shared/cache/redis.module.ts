import { Global, Inject, Injectable, Logger, Module, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import type { Env } from '../config/env';
import { RateLimiter } from './rate-limiter';
import { REDIS } from './redis.token';

export { REDIS } from './redis.token';

@Injectable()
class RedisShutdown implements OnModuleDestroy {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async onModuleDestroy(): Promise<void> {
    // quit() espera a fila de comandos; com o Redis fora do ar ela nunca esvazia e o
    // desligamento da aplicação trava. Nesse caso, derruba a conexão direto.
    if (this.redis.status === 'ready') {
      await this.redis.quit();
    } else {
      this.redis.disconnect();
    }
  }
}

@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const logger = new Logger('Redis');
        const client = new Redis(config.get('REDIS_URL', { infer: true }), {
          // Vale também para comandos na fila offline: com o Redis fora do ar, o comando falha
          // em 1 s em vez de esperar a reconexão (o rate limit do login falha fechado).
          commandTimeout: 1_000,
          // Com o Redis fora do ar, o disconnect() do desligamento espera o socket fechar e só o
          // destrói depois deste prazo (padrão 2 s), segurando o processo. Meio segundo basta: com
          // o Redis no ar o desligamento usa o quit(), que não passa por aqui.
          disconnectTimeout: 500,
        });
        // Sem listener, o ioredis imprime "Unhandled error event" a cada tentativa de reconexão.
        client.on('error', (error: NodeJS.ErrnoException) =>
          logger.warn(`Redis indisponível: ${error.code ?? error.message}`),
        );
        return client;
      },
    },
    RedisShutdown,
    RateLimiter,
  ],
  exports: [REDIS, RateLimiter],
})
export class RedisModule {}
