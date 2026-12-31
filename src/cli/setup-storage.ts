import 'dotenv/config';
import { createStorageClient, setupBucket } from '../modules/catalog/images/image-storage';
import { validateEnv } from '../shared/config/env';

/**
 * Prepara o armazenamento das fotos: cria o bucket e libera a leitura pública de cada arquivo.
 * Pode rodar de novo sem problema.
 *
 *   npm run storage:setup
 */
async function main(): Promise<void> {
  const env = validateEnv(process.env);
  const client = createStorageClient(env);
  try {
    await setupBucket(client, env.STORAGE_BUCKET);
    console.log(`Bucket pronto: ${env.STORAGE_BUCKET} em ${env.STORAGE_ENDPOINT}`);
  } finally {
    client.destroy();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
