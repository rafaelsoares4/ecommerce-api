import { BadRequestException, createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

const FORMAT = /^[A-Za-z0-9_-]{16,128}$/;

/** Valor do header, ou 400: a rota que usa este decorator exige a chave. */
export function parseIdempotencyKey(header: string | string[] | undefined): string {
  if (typeof header !== 'string' || !FORMAT.test(header)) {
    throw new BadRequestException(
      'Envie o header Idempotency-Key com 16 a 128 letras, números, "-" ou "_" (ex.: um UUID)',
    );
  }
  return header;
}

/** Chave que o cliente gera por tentativa de compra e repete nos reenvios. */
export const IdempotencyKey = createParamDecorator((_: unknown, context: ExecutionContext) =>
  parseIdempotencyKey(
    context.switchToHttp().getRequest<FastifyRequest>().headers['idempotency-key'],
  ),
);
