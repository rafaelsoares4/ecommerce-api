import type { VariantSnapshot } from '../catalog/catalog.module';
import { DomainError } from '../../shared/errors/application-errors';
import {
  MAX_ITEMS_PER_CART,
  assertPurchasable,
  assertRoomForNewItem,
  buildCartView,
} from './cart-rules';

const snapshot = (id: string, overrides: Partial<VariantSnapshot> = {}): VariantSnapshot => ({
  variantId: id,
  sku: `SKU-${id}`,
  priceCents: 1000,
  productName: 'Camiseta',
  productSlug: 'camiseta',
  selection: { Cor: 'Azul' },
  purchasable: true,
  ...overrides,
});

describe('buildCartView', () => {
  it('soma os itens disponíveis com o preço do catálogo', () => {
    const view = buildCartView(
      [
        { variantId: 'a', quantity: 2 },
        { variantId: 'b', quantity: 3 },
      ],
      new Map([
        ['a', snapshot('a', { priceCents: 1990 })],
        ['b', snapshot('b', { priceCents: 500 })],
      ]),
      new Map(),
    );

    expect(view.subtotalCents).toBe(2 * 1990 + 3 * 500);
    expect(view.totalQuantity).toBe(5);
    expect(view.hasUnavailableItems).toBe(false);
    expect(view.items[0]).toMatchObject({ unitPriceCents: 1990, lineTotalCents: 3980 });
  });

  it('item indisponível continua na lista, sem preço e fora do total', () => {
    const view = buildCartView(
      [
        { variantId: 'a', quantity: 1 },
        { variantId: 'b', quantity: 4 },
      ],
      new Map([
        ['a', snapshot('a')],
        ['b', snapshot('b', { purchasable: false })],
      ]),
      new Map(),
    );

    expect(view.items).toHaveLength(2);
    expect(view.items[1]).toMatchObject({
      available: false,
      unitPriceCents: null,
      lineTotalCents: null,
    });
    expect(view.subtotalCents).toBe(1000);
    expect(view.totalQuantity).toBe(1);
    expect(view.hasUnavailableItems).toBe(true);
  });

  it('carrinho vazio', () => {
    expect(buildCartView([], new Map(), new Map())).toEqual({
      items: [],
      subtotalCents: 0,
      totalQuantity: 0,
      hasUnavailableItems: false,
      hasUnreservedItems: false,
    });
  });

  it('item reservado só quando a reserva no prazo cobre a quantidade', () => {
    const until = new Date('2026-12-18T21:00:00Z');
    const view = buildCartView(
      [
        { variantId: 'a', quantity: 2 },
        { variantId: 'b', quantity: 3 },
        { variantId: 'c', quantity: 1 },
      ],
      new Map([
        ['a', snapshot('a')],
        ['b', snapshot('b')],
        ['c', snapshot('c')],
      ]),
      new Map([
        ['a', { quantity: 2, expiresAt: until }],
        ['b', { quantity: 1, expiresAt: until }],
      ]),
    );

    expect(view.items.map((i) => [i.reserved, i.reservedUntil])).toEqual([
      [true, until],
      [false, null],
      [false, null],
    ]);
    expect(view.hasUnreservedItems).toBe(true);
  });

  it('item indisponível sem reserva não conta como sem reserva', () => {
    const view = buildCartView(
      [{ variantId: 'a', quantity: 1 }],
      new Map([['a', snapshot('a', { purchasable: false })]]),
      new Map(),
    );

    expect(view.hasUnavailableItems).toBe(true);
    expect(view.hasUnreservedItems).toBe(false);
  });
});

describe('regras de entrada', () => {
  it('recusa variante inexistente ou indisponível com o mesmo erro', () => {
    expect(() => assertPurchasable(undefined)).toThrow(DomainError);
    expect(() => assertPurchasable(snapshot('a', { purchasable: false }))).toThrow(
      'Variante indisponível para compra',
    );
    expect(() => assertPurchasable(snapshot('a'))).not.toThrow();
  });

  it('item novo só entra abaixo do teto', () => {
    expect(() => assertRoomForNewItem(MAX_ITEMS_PER_CART - 1)).not.toThrow();
    expect(() => assertRoomForNewItem(MAX_ITEMS_PER_CART)).toThrow(DomainError);
  });
});
