import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import type Redis from 'ioredis';
import { execFileSync } from 'node:child_process';
import type { TestImageStorage } from './image-storage';

export const ADMIN_EMAIL = 'admin@e2e.test';
export const ADMIN_PASSWORD = 'senha-do-admin-e2e';

export const GATEWAY_API_KEY = 'e2e-gateway-key-'.padEnd(64, 'x');
export const WEBHOOK_SECRET = 'e2e-webhook-secret-'.padEnd(64, 'x');

export interface TestApp {
  app: NestFastifyApplication;
  /** Access token de um admin criado pelo AuthService (como faz o `npm run admin:create`). */
  adminToken: string;
  /** Apaga os contadores de rate limit, para um teste não esgotar o limite do seguinte. */
  resetRateLimits(): Promise<void>;
  postgres: StartedPostgreSqlContainer;
  redis: StartedRedisContainer;
  /** Derruba o Redis no meio do teste (o close() não tenta derrubar de novo). */
  stopRedis(): Promise<void>;
  close(): Promise<void>;
}

/** Sobe Postgres e Redis reais, aplica as migrações e inicia a aplicação inteira. */
export async function startTestApp(
  options: {
    jobs?: boolean;
    gatewayUrl?: string;
    trustedProxies?: string[];
    imageStorage?: TestImageStorage;
  } = {},
): Promise<TestApp> {
  const [postgres, redis] = await Promise.all([
    new PostgreSqlContainer('postgres:17-alpine').start(),
    new RedisContainer('redis:8-alpine').start(),
  ]);
  process.env.DATABASE_URL = postgres.getConnectionUri();
  process.env.REDIS_URL = redis.getConnectionUrl();
  // Desligados por padrão: o agendador cancelaria pedidos vencidos no meio de um teste.
  process.env.JOBS_ENABLED = String(options.jobs ?? false);
  process.env.JWT_SECRET = 'e2e-jwt-secret-'.padEnd(64, 'x');
  // Sem gateway, a porta 9 recusa a conexão na hora.
  process.env.PAYMENT_GATEWAY_URL = options.gatewayUrl ?? 'http://127.0.0.1:9';
  process.env.PAYMENT_GATEWAY_API_KEY = GATEWAY_API_KEY;
  process.env.PAYMENT_WEBHOOK_SECRETS = WEBHOOK_SECRET;
  const storage = options.imageStorage;
  process.env.STORAGE_ENDPOINT = storage?.endpoint ?? 'http://127.0.0.1:9';
  process.env.STORAGE_ACCESS_KEY_ID = storage?.accessKeyId ?? 'sem-armazenamento';
  process.env.STORAGE_SECRET_ACCESS_KEY = storage?.secretAccessKey ?? 'sem-armazenamento';
  process.env.IMAGES_PUBLIC_URL = `${process.env.STORAGE_ENDPOINT}/${storage?.bucket ?? 'x'}`;

  execFileSync('npx', ['prisma', 'migrate', 'deploy'], { env: process.env, stdio: 'pipe' });

  // Importado só agora: o ConfigModule.forRoot lê o ambiente quando o módulo é carregado,
  // e as URLs dos containers só existem depois que eles sobem.
  const { AppModule } = await import('../../src/app.module.js');
  const { AuthService } = await import('../../src/modules/auth/auth.service.js');
  const { REDIS } = await import('../../src/shared/cache/redis.token.js');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const { configureHttpApp, createHttpAdapter, HTTP_APP_OPTIONS } =
    await import('../../src/shared/http/http-server.js');
  const app = moduleRef.createNestApplication<NestFastifyApplication>(
    createHttpAdapter(options.trustedProxies ?? []),
    HTTP_APP_OPTIONS,
  );
  configureHttpApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  await app.get(AuthService).createAdmin(ADMIN_EMAIL, ADMIN_PASSWORD);
  const login = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  const adminToken = login.json<{ accessToken: string }>().accessToken;

  const redisClient = app.get<Redis>(REDIS);
  let redisStopped = false;
  return {
    app,
    adminToken,
    async resetRateLimits() {
      const keys = await redisClient.keys('ratelimit:*');
      if (keys.length) await redisClient.del(...keys);
    },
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
