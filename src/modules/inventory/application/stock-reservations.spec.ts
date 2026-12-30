import { HoldLimitReachedError, InsufficientStockError } from '../domain/stock';
import type { Clock, HeldReservation, InventoryRepository, UnitOfWork } from './ports';
import { StockReservations } from './stock-reservations';

/** Repositório em memória: só o que as reservas usam. */
class FakeRepo implements Partial<InventoryRepository> {
  onHandByVariant = new Map<string, number>();
  reservations = new Map<string, HeldReservation & { holder: string }>();
  locked: string[] = [];

  private key = (holder: string, variantId: string) => `${holder}|${variantId}`;
  private active = (now: Date) => [...this.reservations.values()].filter((r) => r.expiresAt > now);

  lockLevel = (variantId: string) => {
    this.locked.push(variantId);
    return Promise.resolve(this.onHandByVariant.get(variantId) ?? null);
  };
  reservedByOthers = (variantId: string, exceptHolder: string, now: Date) =>
    Promise.resolve(
      this.active(now)
        .filter((r) => r.variantId === variantId && r.holder !== exceptHolder)
        .reduce((sum, r) => sum + r.quantity, 0),
    );
  findReservation = (holder: string, variantId: string) =>
    Promise.resolve(this.reservations.get(this.key(holder, variantId)) ?? null);
  upsertReservation = (holder: string, r: HeldReservation) => {
    this.reservations.set(this.key(holder, r.variantId), { ...r, holder });
    return Promise.resolve();
  };
  endReservation = (holder: string, variantId: string, now: Date) => {
    const r = this.reservations.get(this.key(holder, variantId));
    if (r && r.expiresAt > now) r.expiresAt = now;
    return Promise.resolve();
  };
  deleteReservationsEndedBefore = (before: Date) => {
    let count = 0;
    for (const [key, r] of this.reservations) {
      if (r.expiresAt <= before) {
        this.reservations.delete(key);
        count++;
      }
    }
    return Promise.resolve(count);
  };
}

describe('StockReservations', () => {
  let repo: FakeRepo;
  let now: Date;
  let runs: number;
  let reservations: StockReservations;

  beforeEach(() => {
    repo = new FakeRepo();
    now = new Date('2026-12-18T20:00:00Z');
    runs = 0;
    const uow: UnitOfWork = {
      run: (work) => {
        runs++;
        return work();
      },
    };
    const clock: Clock = { now: () => now };
    reservations = new StockReservations(repo as unknown as InventoryRepository, uow, clock);
  });

  it('prende as unidades por 30 min, travando o saldo, numa transação', async () => {
    repo.onHandByVariant.set('v', 5);

    await reservations.hold('cart:a', 'v', 3);

    expect(repo.locked).toEqual(['v']);
    expect(runs).toBe(1);
    expect(repo.reservations.get('cart:a|v')).toMatchObject({
      quantity: 3,
      expiresAt: new Date('2026-12-18T20:30:00Z'),
    });
  });

  it('não prende acima do que os outros deixaram', async () => {
    repo.onHandByVariant.set('v', 5);
    await reservations.hold('cart:a', 'v', 3);

    await expect(reservations.hold('cart:b', 'v', 3)).rejects.toThrow(InsufficientStockError);
    await reservations.hold('cart:b', 'v', 2);
  });

  it('variante sem saldo cadastrado é sem estoque', async () => {
    await expect(reservations.hold('cart:a', 'v', 1)).rejects.toThrow(InsufficientStockError);
  });

  it('reserva vencida não segura estoque e é apagada pela limpeza', async () => {
    repo.onHandByVariant.set('v', 2);
    await reservations.hold('cart:a', 'v', 2);

    now = new Date('2026-12-18T20:30:00Z');
    await reservations.hold('cart:b', 'v', 2);

    // A limpeza espera os 30 min do teto depois do fim de cada reserva.
    now = new Date('2026-12-18T21:00:01Z');
    expect(await reservations.releaseExpired()).toBe(1);
    now = new Date('2026-12-18T21:30:01Z');
    expect(await reservations.releaseExpired()).toBe(1);
    expect(repo.reservations.size).toBe(0);
  });

  it('renovar a mesma quantidade adia o prazo', async () => {
    repo.onHandByVariant.set('v', 1);
    await reservations.hold('cart:a', 'v', 1);

    now = new Date('2026-12-18T20:10:00Z');
    await reservations.hold('cart:a', 'v', 1);

    expect(repo.reservations.get('cart:a|v')?.expiresAt).toEqual(new Date('2026-12-18T20:40:00Z'));
  });

  it('renovar sem parar não segura além de 2 h; vencida, a reserva recomeça', async () => {
    repo.onHandByVariant.set('v', 1);
    for (let minutes = 0; minutes <= 120; minutes += 29) {
      now = new Date(Date.parse('2026-12-18T20:00:00Z') + minutes * 60_000);
      await reservations.hold('cart:a', 'v', 1);
    }
    // Última renovação às 21:56: o prazo para no teto (22:00), não às 22:26.
    expect(repo.reservations.get('cart:a|v')).toMatchObject({
      heldSince: new Date('2026-12-18T20:00:00Z'),
      expiresAt: new Date('2026-12-18T22:00:00Z'),
    });

    // No teto, o dono espera 30 min; a unidade fica livre para os outros.
    now = new Date('2026-12-18T22:10:00Z');
    await expect(reservations.hold('cart:a', 'v', 1)).rejects.toThrow(HoldLimitReachedError);
    await reservations.hold('cart:b', 'v', 1);
    await reservations.release('cart:b', 'v');

    now = new Date('2026-12-18T22:30:00Z');
    await reservations.hold('cart:a', 'v', 1);
    expect(repo.reservations.get('cart:a|v')?.heldSince).toEqual(now);
  });

  it('tirar e pôr o item de novo não zera o teto', async () => {
    repo.onHandByVariant.set('v', 1);
    for (const minutes of [0, 29, 58, 87, 110]) {
      now = new Date(Date.parse('2026-12-18T20:00:00Z') + minutes * 60_000);
      await reservations.hold('cart:a', 'v', 1);
    }
    await reservations.release('cart:a', 'v');
    await reservations.hold('cart:a', 'v', 1);

    expect(repo.reservations.get('cart:a|v')).toMatchObject({
      heldSince: new Date('2026-12-18T20:00:00Z'),
      expiresAt: new Date('2026-12-18T22:00:00Z'),
    });
  });

  it('soltar libera as unidades na hora', async () => {
    repo.onHandByVariant.set('v', 1);
    await reservations.hold('cart:a', 'v', 1);
    await reservations.release('cart:a', 'v');

    await reservations.hold('cart:b', 'v', 1);
  });

  it('reserva de novo depois de vencer conta o teto a partir de agora', async () => {
    repo.onHandByVariant.set('v', 1);
    await reservations.hold('cart:a', 'v', 1);

    now = new Date('2026-12-18T21:00:00Z');
    await reservations.hold('cart:a', 'v', 1);

    expect(repo.reservations.get('cart:a|v')).toMatchObject({
      heldSince: new Date('2026-12-18T21:00:00Z'),
      expiresAt: new Date('2026-12-18T21:30:00Z'),
    });
  });
});
