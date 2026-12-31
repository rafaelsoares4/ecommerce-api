import { PayloadTooLargeException, UnsupportedMediaTypeException } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { Readable } from 'node:stream';
import { IMAGE_LIMIT_BYTES } from '../../../shared/http/http-server';

/**
 * Lê a foto do corpo da requisição. Roda no controller, depois dos guards: quem não é admin é
 * recusado antes de a API guardar qualquer byte na memória.
 */
export async function readImageUpload(request: FastifyRequest): Promise<Buffer> {
  const body = request.body;
  if (!(body instanceof Readable)) {
    throw new UnsupportedMediaTypeException('Envie a foto no corpo, como JPEG, PNG ou WebP');
  }
  if (Number(request.headers['content-length'] ?? 0) > IMAGE_LIMIT_BYTES) throw tooLarge();

  const chunks: Buffer[] = [];
  let size = 0;
  // destroyOnReturn false: destruir o corpo fecharia a conexão antes de o 413 sair.
  for await (const chunk of body.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > IMAGE_LIMIT_BYTES) throw tooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

function tooLarge(): PayloadTooLargeException {
  return new PayloadTooLargeException(
    `A foto passa do limite de ${IMAGE_LIMIT_BYTES / 1024 / 1024} MB`,
  );
}
