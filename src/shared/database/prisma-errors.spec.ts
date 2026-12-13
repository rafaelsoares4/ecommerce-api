import { Prisma } from '../../generated/prisma/client';
import { uniqueViolation } from './prisma-errors';

const prismaError = (code: string, meta: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError('erro', { code, clientVersion: 'test', meta });

describe('uniqueViolation', () => {
  it('lê o índice violado no formato dos driver adapters (Prisma 7)', () => {
    const error = prismaError('P2002', {
      driverAdapterError: { cause: { constraint: { index: 'products_slug_key' } } },
    });

    expect(uniqueViolation(error)).toBe('products_slug_key');
  });

  it('lê os campos no formato antigo (meta.target)', () => {
    expect(uniqueViolation(prismaError('P2002', { target: ['sku'] }))).toBe('sku');
  });

  it('devolve null para outros erros', () => {
    expect(uniqueViolation(prismaError('P2025', {}))).toBeNull();
    expect(uniqueViolation(new Error('x'))).toBeNull();
  });
});
