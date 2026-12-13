import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module';
import type { Env } from './shared/config/env';

async function bootstrap(): Promise<void> {
  // requestTimeout: o padrão do Fastify é 0 (sem limite); sem proxy reverso na frente, um
  // cliente lento seguraria a conexão indefinidamente.
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ requestTimeout: 30_000 }),
  );
  app.enableShutdownHooks();

  const config = app.get<ConfigService<Env, true>>(ConfigService);
  await app.listen({ port: config.get('PORT', { infer: true }), host: '0.0.0.0' });
}

void bootstrap();
