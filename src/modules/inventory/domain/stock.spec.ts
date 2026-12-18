import { DomainError } from '../../../shared/errors/application-errors';
import {
  InsufficientStockError,
  LOW_STOCK_THRESHOLD,
  MAX_MOVEMENT_QUANTITY,
  HOLD_COOLDOWN_MS,
  HoldLimitReachedError,
  MAX_HOLD_MS,
  holdStart,
  RESERVATION_TTL_MS,
  StockLevel,
  cartHolder,
  movementDelta,
  reservationExpiry,
  stockStatus,
} from './stock';

describe('StockLevel', () => {
  it('prende até o disponível (físico menos as reservas dos outros)', () => {
    const level = new StockLevel(10, 7, 0);

    expect(level.availableToHolder).toBe(3);
    expect(() => level.assertCanHold(3)).not.toThrow();
    expect(() => level.assertCanHold(4)).toThrow(InsufficientStockError);
  });

  it('o que o próprio dono já tem não conta contra ele', () => {
    // 10 no físico, 6 com outros, 4 com este dono: ele pode manter os 4, não passar disso.
    const level = new StockLevel(10, 6, 4);

    expect(() => level.assertCanHold(4)).not.toThrow();
    expect(() => level.assertCanHold(5)).toThrow(InsufficientStockError);
  });

  it('diminuir sempre pode, mesmo com o físico abaixo das reservas', () => {
    // Um ajuste tirou unidades depois das reservas: 2 no físico, 5 com outros, 3 com este dono.
    const level = new StockLevel(2, 5, 3);

    expect(level.availableToHolder).toBe(0);
    expect(() => level.assertCanHold(1)).not.toThrow();
    expect(() => level.assertCanHold(3)).not.toThrow();
    expect(() => level.assertCanHold(4)).toThrow(InsufficientStockError);
  });

  it('sem estoque, nada entra', () => {
    expect(() => new StockLevel(0, 0, 0).assertCanHold(1)).toThrow(
      'Estoque insuficiente para esta quantidade',
    );
  });
});

describe('stockStatus', () => {
  it('diz só a situação, com "últimas unidades" até o limite', () => {
    expect(stockStatus(0)).toBe('OUT_OF_STOCK');
    expect(stockStatus(-2)).toBe('OUT_OF_STOCK');
    expect(stockStatus(1)).toBe('LOW_STOCK');
    expect(stockStatus(LOW_STOCK_THRESHOLD)).toBe('LOW_STOCK');
    expect(stockStatus(LOW_STOCK_THRESHOLD + 1)).toBe('IN_STOCK');
  });
});

describe('movementDelta', () => {
  it('entrada só soma; ajuste soma ou subtrai', () => {
    expect(movementDelta('RECEIPT', 5)).toBe(5);
    expect(movementDelta('ADJUSTMENT', -3)).toBe(-3);
    expect(movementDelta('ADJUSTMENT', 2)).toBe(2);
  });

  it('recusa zero, fração, entrada negativa e quantidade acima do teto', () => {
    expect(() => movementDelta('ADJUSTMENT', 0)).toThrow(DomainError);
    expect(() => movementDelta('RECEIPT', 1.5)).toThrow(DomainError);
    expect(() => movementDelta('RECEIPT', -1)).toThrow('Entrada de estoque só soma');
    expect(() => movementDelta('RECEIPT', MAX_MOVEMENT_QUANTITY + 1)).toThrow(DomainError);
    expect(() => movementDelta('ADJUSTMENT', -MAX_MOVEMENT_QUANTITY - 1)).toThrow(DomainError);
  });
});

describe('reservas', () => {
  it('vencem 30 minutos depois', () => {
    const now = new Date('2026-12-18T20:00:00Z');

    expect(reservationExpiry(now, now).getTime() - now.getTime()).toBe(RESERVATION_TTL_MS);
    expect(RESERVATION_TTL_MS).toBe(30 * 60 * 1000);
  });

  it('renovar nunca passa de 2 h desde o início da reserva', () => {
    const heldSince = new Date('2026-12-18T20:00:00Z');

    expect(reservationExpiry(new Date('2026-12-18T21:00:00Z'), heldSince)).toEqual(
      new Date('2026-12-18T21:30:00Z'),
    );
    expect(reservationExpiry(new Date('2026-12-18T21:50:00Z'), heldSince)).toEqual(
      new Date('2026-12-18T22:00:00Z'),
    );
    expect(MAX_HOLD_MS).toBe(2 * 60 * 60 * 1000);
  });

  it('o início continua o da reserva anterior até 30 min depois de ela acabar', () => {
    const previous = {
      heldSince: new Date('2026-12-18T20:00:00Z'),
      expiresAt: new Date('2026-12-18T20:40:00Z'),
    };

    expect(holdStart(null, new Date('2026-12-18T21:00:00Z'))).toEqual(
      new Date('2026-12-18T21:00:00Z'),
    );
    expect(holdStart(previous, new Date('2026-12-18T21:09:59Z'))).toEqual(previous.heldSince);
    expect(holdStart(previous, new Date('2026-12-18T21:10:00Z'))).toEqual(
      new Date('2026-12-18T21:10:00Z'),
    );
    expect(HOLD_COOLDOWN_MS).toBe(30 * 60 * 1000);
  });

  it('passado o teto, recusa até a espera acabar', () => {
    const previous = {
      heldSince: new Date('2026-12-18T20:00:00Z'),
      expiresAt: new Date('2026-12-18T22:00:00Z'),
    };

    expect(() => holdStart(previous, new Date('2026-12-18T22:29:59Z'))).toThrow(
      HoldLimitReachedError,
    );
    expect(holdStart(previous, new Date('2026-12-18T22:30:00Z'))).toEqual(
      new Date('2026-12-18T22:30:00Z'),
    );
  });

  it('o dono do carrinho é "cart:<userId>"', () => {
    expect(cartHolder('abc')).toBe('cart:abc');
  });
});
