import { Money } from '../../../shared/money/money';
import { variantLabel } from './catalog-rules';
import type { ProductRecord } from './products.types';

/** Visão de gestão: tudo, inclusive rascunhos e variantes arquivadas. */
export function toAdminView(product: ProductRecord) {
  const optionNames = product.options.map((o) => o.name);
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    description: product.description,
    status: product.status,
    category: product.category,
    options: product.options.map((o) => ({ name: o.name, values: o.values.map((v) => v.value) })),
    variants: product.variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      label: variantLabel(optionNames, v.selection),
      priceCents: v.priceCents,
      status: v.status,
      options: v.selection,
    })),
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

/**
 * Visão da vitrine: só variantes ativas, e só os valores de opção que alguma delas usa
 * (o seletor não oferece "Preto" se nenhuma variante preta está à venda).
 */
export function toPublicView(product: ProductRecord) {
  const optionNames = product.options.map((o) => o.name);
  const variants = product.variants.filter((v) => v.status === 'ACTIVE');
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    description: product.description,
    category: { name: product.category.name, slug: product.category.slug },
    priceFromCents: Money.min(variants.map((v) => Money.fromCents(v.priceCents)))?.cents ?? null,
    options: product.options.map((o) => ({
      name: o.name,
      values: o.values
        .map((v) => v.value)
        .filter((value) => variants.some((variant) => variant.selection[o.name] === value)),
    })),
    variants: variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      label: variantLabel(optionNames, v.selection),
      priceCents: v.priceCents,
      options: v.selection,
    })),
  };
}
