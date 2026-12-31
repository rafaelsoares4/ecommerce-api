import type { StockLevels } from '../../inventory/application/stock-levels';
import type { StockReservations } from '../../inventory/application/stock-reservations';
import { OrderLifecycle } from './order-lifecycle';
import type { OrderRepository, StatusUpdate } from './ports';

describe('OrderLifecycle.cancelExpired', () => {
  it('a falha de um pedido não segura os outros e diz qual foi e por quê', async () => {
    const now = new Date('2026-12-30T12:00:00Z');
    const updates: string[] = [];
    const cause = new Error('causa real');
    const orders: Partial<OrderRepository> = {
      findExpired: () => Promise.resolve(['a', 'b', 'c']),
      lock: () => Promise.resolve(true),
      findForChange: (id) =>
        Promise.resolve({
          id,
          userId: 'u',
          status: 'PENDING',
          expiresAt: now,
          paidAt: null,
          refundedAt: null,
          items: [],
        }),
      updateStatus: (id: string, change: StatusUpdate) => {
        if (id === 'b') return Promise.reject(cause);
        updates.push(`${id}:${change.to}:${change.cancelReason}`);
        return Promise.resolve();
      },
    };
    const lifecycle = new OrderLifecycle(
      orders as OrderRepository,
      { run: (work) => work() },
      { now: () => now },
      {} as StockLevels,
      { releaseAll: () => Promise.resolve() } as unknown as StockReservations,
    );

    const error: unknown = await lifecycle.cancelExpired().catch((e: unknown) => e);

    expect(updates).toEqual(['a:CANCELED:EXPIRED', 'c:CANCELED:EXPIRED']);
    expect(error).toBeInstanceOf(AggregateError);
    const [failure] = (error as AggregateError).errors as Error[];
    expect(failure.message).toContain('Pedido b');
    expect(failure.cause).toBe(cause);
  });

  it.each(['PAID', 'CANCELED'] as const)(
    'pedido que virou %s entre a busca e a trava fica como está',
    async (status) => {
      const now = new Date('2026-12-30T12:00:00Z');
      const updateStatus = jest.fn(() => Promise.resolve());
      const restock = jest.fn(() => Promise.resolve());
      const releaseAll = jest.fn(() => Promise.resolve());
      const orders: Partial<OrderRepository> = {
        findExpired: () => Promise.resolve(['a']),
        lock: () => Promise.resolve(true),
        findForChange: (id) =>
          Promise.resolve({
            id,
            userId: 'u',
            status,
            expiresAt: now,
            paidAt: status === 'PAID' ? now : null,
            refundedAt: null,
            items: [],
          }),
        updateStatus,
      };
      const lifecycle = new OrderLifecycle(
        orders as OrderRepository,
        { run: (work) => work() },
        { now: () => now },
        { restock } as unknown as StockLevels,
        { releaseAll } as unknown as StockReservations,
      );

      await expect(lifecycle.cancelExpired()).resolves.toBe(0);
      expect(updateStatus).not.toHaveBeenCalled();
      expect(restock).not.toHaveBeenCalled();
      expect(releaseAll).not.toHaveBeenCalled();
    },
  );
});
