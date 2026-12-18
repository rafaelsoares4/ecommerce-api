import type { PrismaService } from './prisma.service';
import { Transactions } from './transactions';

/** `$transaction` falso: conta as transações abertas e entrega um cliente de mentira. */
const fakePrisma = () => {
  const tx = { name: 'tx' };
  const prisma = {
    opened: 0,
    $transaction: jest.fn(async (work: (client: unknown) => Promise<unknown>) => {
      prisma.opened++;
      return work(tx);
    }),
  };
  return { prisma, tx };
};

describe('Transactions', () => {
  it('fora de uma transação, o cliente é o PrismaService', () => {
    const { prisma } = fakePrisma();
    const transactions = new Transactions(prisma as unknown as PrismaService);

    expect(transactions.client).toBe(prisma);
  });

  it('dentro de run, o cliente é o da transação, e volta ao PrismaService depois', async () => {
    const { prisma, tx } = fakePrisma();
    const transactions = new Transactions(prisma as unknown as PrismaService);

    const seen = await transactions.run(() => Promise.resolve(transactions.client));

    expect(seen).toBe(tx);
    expect(transactions.client).toBe(prisma);
  });

  it('run aninhado entra na transação em curso, sem abrir outra', async () => {
    const { prisma, tx } = fakePrisma();
    const transactions = new Transactions(prisma as unknown as PrismaService);

    const inner = await transactions.run(() =>
      transactions.run(() => Promise.resolve(transactions.client)),
    );

    expect(inner).toBe(tx);
    expect(prisma.opened).toBe(1);
  });
});
