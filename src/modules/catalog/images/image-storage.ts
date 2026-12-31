import {
  CreateBucketCommand,
  DeleteObjectCommand,
  PutBucketPolicyCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../shared/config/env';
import { UnavailableError } from '../../../shared/errors/application-errors';
import { IMAGES_PREFIX } from './image-rules';

type StorageEnv = Pick<
  Env,
  'STORAGE_ENDPOINT' | 'STORAGE_REGION' | 'STORAGE_ACCESS_KEY_ID' | 'STORAGE_SECRET_ACCESS_KEY'
>;

export function createStorageClient(env: StorageEnv): S3Client {
  return new S3Client({
    endpoint: env.STORAGE_ENDPOINT,
    region: env.STORAGE_REGION,
    credentials: {
      accessKeyId: env.STORAGE_ACCESS_KEY_ID,
      secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY,
    },
    // Bucket no caminho, e não no nome do host: funciona em qualquer servidor compatível.
    forcePathStyle: true,
    // O checksum automático do SDK é recusado por parte dos serviços compatíveis.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    maxAttempts: 2,
    // Sem limite, um armazenamento parado seguraria a requisição do admin para sempre.
    requestHandler: {
      connectionTimeout: 2_000,
      requestTimeout: 10_000,
      throwOnRequestTimeout: true,
    },
  });
}

/** Cria o bucket com leitura pública de cada foto; listar e gravar seguem exigindo a chave. */
export async function setupBucket(client: S3Client, bucket: string): Promise<void> {
  try {
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
  } catch (error) {
    const alreadyOurs =
      error instanceof S3ServiceException && error.name === 'BucketAlreadyOwnedByYou';
    if (!alreadyOurs) throw error;
  }
  const policy = {
    Version: '2012-10-17',
    Statement: [
      {
        Effect: 'Allow',
        Principal: '*',
        Action: 's3:GetObject',
        // Só a pasta das fotos: o bucket pode já guardar outros arquivos.
        Resource: `arn:aws:s3:::${bucket}/${IMAGES_PREFIX}*`,
      },
    ],
  };
  await client.send(new PutBucketPolicyCommand({ Bucket: bucket, Policy: JSON.stringify(policy) }));
}

/** Arquivos das fotos, num armazenamento compatível com S3. */
@Injectable()
export class ImageStorage implements OnModuleDestroy {
  private readonly logger = new Logger('ImageStorage');
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly publicUrl: string;

  constructor(config: ConfigService<Env, true>) {
    const get = <K extends keyof Env>(key: K): Env[K] => config.get(key, { infer: true });
    this.client = createStorageClient({
      STORAGE_ENDPOINT: get('STORAGE_ENDPOINT'),
      STORAGE_REGION: get('STORAGE_REGION'),
      STORAGE_ACCESS_KEY_ID: get('STORAGE_ACCESS_KEY_ID'),
      STORAGE_SECRET_ACCESS_KEY: get('STORAGE_SECRET_ACCESS_KEY'),
    });
    this.bucket = get('STORAGE_BUCKET');
    this.publicUrl = get('IMAGES_PUBLIC_URL');
  }

  onModuleDestroy(): void {
    this.client.destroy();
  }

  urlOf(key: string): string {
    return `${this.publicUrl}/${key}`;
  }

  async save(key: string, webp: Buffer): Promise<void> {
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: webp,
          ContentType: 'image/webp',
          // Cada envio tem um nome novo: o arquivo de um endereço nunca muda.
          CacheControl: 'public, max-age=31536000, immutable',
        }),
      );
    } catch (error) {
      this.logger.error(`Falha ao gravar ${key}: ${describe(error)}`);
      throw new UnavailableError('O armazenamento de fotos não respondeu; tente de novo');
    }
  }

  /**
   * Apaga o arquivo de uma foto que já saiu do banco. Uma falha não desfaz a exclusão: fica no log,
   * com o endereço do arquivo que sobrou.
   */
  async discard(key: string): Promise<void> {
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
    } catch (error) {
      this.logger.error(`Arquivo sem dono em ${key}: ${describe(error)}`);
    }
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}
