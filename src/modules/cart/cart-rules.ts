import type { VariantSnapshot } from '../catalog/catalog.module';
import { DomainError } from '../../shared/errors/application-errors';
import { Money } from '../../shared/money/money';

/** Limites de negócio do carrinho (ASVS 2.1.3): também na CHECK de `cart_items.quantity`. */
export const MAX_QUANTITY_PER_ITEM = 10;
export const MAX_ITEMS_PER_CART = 50;

export interface CartItemRow {
  variantId: string;
  quantity: number;
}

export interface CartItemView {
  variantId: string;
  sku: string;
  productName: string;
  productSlug: string;
  selection: Record<string, string>;
  quantity: number;
  /** Disponível = variante ativa de produto publicado. Item indisponível fica fora do total. */
  available: boolean;
  /** Preço atual do catálogo; null quando o item está indisponível. */
  unitPriceCents: number | null;
  lineTotalCents: number | null;
}

export interface CartView {
  items: CartItemView[];
  /** Soma dos itens disponíveis, com o preço atual do catálogo. */
  subtotalCents: number;
  /** Unidades dos itens disponíveis. */
  totalQuantity: number;
  /** Há itens indisponíveis: o cliente precisa removê-los antes de fechar o pedido. */
  hasUnavailableItems: boolean;
}

/**
 * Monta o carrinho com os preços atuais do catálogo. O total é sempre calculado aqui, no
 * servidor: o cliente nunca manda preço (OWASP Business Logic Security Cheat Sheet).
 */
export function buildCartView(
  rows: CartItemRow[],
  variants: ReadonlyMap<string, VariantSnapshot>,
): CartView {
  let subtotal = Money.zero();
  let totalQuantity = 0;
  const items = rows.map((row): CartItemView => {
    const variant = variants.get(row.variantId);
    // A FK com ON DELETE RESTRICT impede apagar variante que está num carrinho.
    if (!variant) throw new Error(`Variante ${row.variantId} do carrinho não existe no catálogo`);
    const line = variant.purchasable
      ? Money.fromCents(variant.priceCents).multiply(row.quantity)
      : null;
    if (line) {
      subtotal = subtotal.add(line);
      totalQuantity += row.quantity;
    }
    return {
      variantId: variant.variantId,
      sku: variant.sku,
      productName: variant.productName,
      productSlug: variant.productSlug,
      selection: variant.selection,
      quantity: row.quantity,
      available: variant.purchasable,
      unitPriceCents: variant.purchasable ? variant.priceCents : null,
      lineTotalCents: line?.cents ?? null,
    };
  });
  return {
    items,
    subtotalCents: subtotal.cents,
    totalQuantity,
    hasUnavailableItems: items.some((item) => !item.available),
  };
}

/** Variante que não existe, arquivada ou de produto não publicado: a mesma resposta (sem oráculo). */
export function assertPurchasable(variant: VariantSnapshot | undefined): void {
  if (!variant?.purchasable) throw new DomainError('Variante indisponível para compra');
}

/** Item novo só entra se o carrinho ainda não chegou ao teto de itens distintos. */
export function assertRoomForNewItem(currentItems: number): void {
  if (currentItems >= MAX_ITEMS_PER_CART) {
    throw new DomainError(`O carrinho aceita no máximo ${MAX_ITEMS_PER_CART} itens diferentes`);
  }
}
