import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module';
import { validateEnv, type Env } from './shared/config/env';
import { configureHttpApp, createHttpAdapter, HTTP_APP_OPTIONS } from './shared/http/http-server';

async function bootstrap(): Promise<void> {
  // O adaptador nasce antes do ConfigModule, por isso lê o ambiente aqui.
  const { TRUSTED_PROXIES } = validateEnv(process.env);
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    createHttpAdapter(TRUSTED_PROXIES),
    HTTP_APP_OPTIONS,
  );
  configureHttpApp(app);
  app.enableShutdownHooks();

  const config = app.get<ConfigService<Env, true>>(ConfigService);
  await app.listen({ port: config.get('PORT', { infer: true }), host: '0.0.0.0' });
}

void bootstrap();
