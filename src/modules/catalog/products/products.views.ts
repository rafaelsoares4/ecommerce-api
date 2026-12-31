import type { StockStatus } from '../../inventory/inventory.module';
import { Money } from '../../../shared/money/money';
import { variantLabel } from './catalog-rules';
import type { ImageRecord, ProductRecord } from './products.types';

/** Endereço público do arquivo de uma foto. */
export type ImageUrl = (productId: string, imageId: string) => string;

export function toImageView(productId: string, image: ImageRecord, urlOf: ImageUrl) {
  const { id, alt, width, height, option } = image;
  return { id, url: urlOf(productId, id), alt, width, height, option };
}

/** Visão de gestão: tudo, inclusive rascunhos e variantes arquivadas. */
export function toAdminView(product: ProductRecord, urlOf: ImageUrl) {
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
    images: product.images.map((image) => toImageView(product.id, image, urlOf)),
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

/**
 * Visão da vitrine: só variantes ativas, e só os valores de opção (e as fotos deles) que alguma
 * delas usa (o seletor não oferece "Preto" se nenhuma variante preta está à venda). Cada variante diz
 * a situação do estoque (disponível, últimas unidades, esgotada), nunca a quantidade.
 */
export function toPublicView(
  product: ProductRecord,
  stock: ReadonlyMap<string, StockStatus>,
  urlOf: ImageUrl,
) {
  const optionNames = product.options.map((o) => o.name);
  const variants = product.variants.filter((v) => v.status === 'ACTIVE');
  const onSale = (name: string, value: string) =>
    variants.some((variant) => variant.selection[name] === value);
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    description: product.description,
    category: { name: product.category.name, slug: product.category.slug },
    priceFromCents: Money.min(variants.map((v) => Money.fromCents(v.priceCents)))?.cents ?? null,
    inStock: variants.some((v) => (stock.get(v.id) ?? 'OUT_OF_STOCK') !== 'OUT_OF_STOCK'),
    options: product.options.map((o) => ({
      name: o.name,
      values: o.values.map((v) => v.value).filter((value) => onSale(o.name, value)),
    })),
    variants: variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      label: variantLabel(optionNames, v.selection),
      priceCents: v.priceCents,
      options: v.selection,
      stock: stock.get(v.id) ?? 'OUT_OF_STOCK',
    })),
    images: product.images
      .filter(({ option }) => !option || onSale(option.name, option.value))
      .map((image) => toImageView(product.id, image, urlOf)),
  };
}
