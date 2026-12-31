import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { validateEnv } from '../shared/config/env';
import { seedCatalog } from './seed/seed-catalog';
import { assertSeedTarget } from './seed/seed-target';

/**
 * Popula a loja com categorias, produtos e estoque de exemplo, para desenvolver o front.
 * Precisa de um admin (`npm run admin:create`), que assina a entrada de estoque.
 *
 *   npm run db:seed
 */
async function main(): Promise<void> {
  // Antes de subir a aplicação, que já agendaria os jobs no banco errado.
  assertSeedTarget(validateEnv(process.env));
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const { published, skipped } = await seedCatalog(app);
    console.log(`Produtos publicados: ${published.length}. Já existiam: ${skipped.length}.`);
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
