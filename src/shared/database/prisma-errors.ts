import { Prisma } from '../../generated/prisma/client';

/**
 * Nome da constraint única violada (P2002), ou null se o erro for outro.
 * Com driver adapters (Prisma 7), o `meta` traz o índice violado em
 * `driverAdapterError.cause.constraint.index` (ex.: "products_slug_key"); versões e engines
 * anteriores traziam os campos em `meta.target`. Lê os dois, nessa ordem.
 */
export function uniqueViolation(error: unknown): string | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
    return null;
  }
  const meta = (error.meta ?? {}) as {
    target?: unknown;
    driverAdapterError?: { cause?: { constraint?: { index?: unknown; fields?: unknown } } };
  };
  const constraint = meta.driverAdapterError?.cause?.constraint;
  if (typeof constraint?.index === 'string') return constraint.index;
  const fields = Array.isArray(meta.target) ? meta.target : constraint?.fields;
  return Array.isArray(fields) ? fields.map(String).join(',') : '';
}
