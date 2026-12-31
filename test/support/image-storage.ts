import type { S3Client } from '@aws-sdk/client-s3';
import { GenericContainer, Wait } from 'testcontainers';
import { createStorageClient, setupBucket } from '../../src/modules/catalog/images/image-storage';

const PORT = 7070;
const ACCESS_KEY_ID = 'e2e-access-key';
const SECRET_ACCESS_KEY = 'e2e-secret-key-'.padEnd(32, 'x');

export interface TestImageStorage {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Com a credencial da API, para conferir os arquivos por fora dela. */
  client: S3Client;
  /** Pode ser chamado no meio do teste; a segunda chamada não faz nada. */
  stop(): Promise<void>;
}

/** O mesmo servidor do docker-compose.yml, com o bucket preparado como o `npm run storage:setup`. */
export async function startImageStorage(): Promise<TestImageStorage> {
  const container = await new GenericContainer('versity/versitygw:v1.12.0')
    .withEnvironment({ ROOT_ACCESS_KEY: ACCESS_KEY_ID, ROOT_SECRET_KEY: SECRET_ACCESS_KEY })
    .withCommand(['--port', `:${PORT}`, '--health', '/_/health', 'posix', '/tmp'])
    .withExposedPorts(PORT)
    .withWaitStrategy(Wait.forHttp('/_/health', PORT))
    .start();
  const endpoint = `http://${container.getHost()}:${container.getMappedPort(PORT)}`;
  const client = createStorageClient({
    STORAGE_ENDPOINT: endpoint,
    STORAGE_REGION: 'us-east-1',
    STORAGE_ACCESS_KEY_ID: ACCESS_KEY_ID,
    STORAGE_SECRET_ACCESS_KEY: SECRET_ACCESS_KEY,
  });
  const bucket = 'product-images';
  await setupBucket(client, bucket);
  // De novo, como quem roda o comando duas vezes: não pode falhar.
  await setupBucket(client, bucket);

  let stopped = false;
  return {
    endpoint,
    bucket,
    accessKeyId: ACCESS_KEY_ID,
    secretAccessKey: SECRET_ACCESS_KEY,
    client,
    async stop() {
      if (stopped) return;
      stopped = true;
      client.destroy();
      await container.stop();
    },
  };
}
