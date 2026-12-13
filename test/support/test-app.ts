import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import { execFileSync } from 'node:child_process';

export const ADMIN_KEY = 'e2e-admin-key-'.padEnd(48, 'x');

export interface TestApp {
  app: NestFastifyApplication;
  postgres: StartedPostgreSqlContainer;
  redis: StartedRedisContainer;
  /** Derruba o Redis no meio do teste (o close() não tenta derrubar de novo). */
  stopRedis(): Promise<void>;
  close(): Promise<void>;
}

/** Sobe Postgres e Redis reais, aplica as migrações e inicia a aplicação inteira. */
export async function startTestApp(): Promise<TestApp> {
  const [postgres, redis] = await Promise.all([
    new PostgreSqlContainer('postgres:17-alpine').start(),
    new RedisContainer('redis:8-alpine').start(),
  ]);
  process.env.DATABASE_URL = postgres.getConnectionUri();
  process.env.REDIS_URL = redis.getConnectionUrl();
  process.env.ADMIN_API_KEY = ADMIN_KEY;

  execFileSync('npx', ['prisma', 'migrate', 'deploy'], { env: process.env, stdio: 'pipe' });

  // Importado só agora: o ConfigModule.forRoot lê o ambiente quando o módulo é carregado,
  // e as URLs dos containers só existem depois que eles sobem.
  const { AppModule } = await import('../../src/app.module.js');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  let redisStopped = false;
  return {
    app,
    postgres,
    redis,
    async stopRedis() {
      redisStopped = true;
      await redis.stop();
    },
    async close() {
      await app.close();
      await Promise.all([postgres.stop(), redisStopped ? undefined : redis.stop()]);
    },
  };
}
