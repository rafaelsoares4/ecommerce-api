import type { ProductStatus, VariantStatus } from './catalog-rules';

export interface OptionRecord {
  id: string;
  name: string;
  values: { id: string; value: string }[];
}

export interface VariantRecord {
  id: string;
  sku: string;
  priceCents: number;
  status: VariantStatus;
  selection: Record<string, string>;
}

export interface ImageRecord {
  id: string;
  alt: string;
  width: number;
  height: number;
  /** Valor de opção que a foto mostra; null quando vale para o produto todo. */
  option: { name: string; value: string } | null;
}

export interface ProductRecord {
  id: string;
  name: string;
  slug: string;
  description: string;
  status: ProductStatus;
  category: { id: string; name: string; slug: string };
  /** Na ordem de exibição. */
  options: OptionRecord[];
  variants: VariantRecord[];
  /** Na ordem de exibição. */
  images: ImageRecord[];
  createdAt: Date;
  updatedAt: Date;
}

export interface ProductSummary {
  id: string;
  name: string;
  slug: string;
  status: ProductStatus;
  category: { name: string; slug: string };
  /** Menor preço entre as variantes ativas; null se não houver nenhuma. */
  priceFromCents: number | null;
  /** A primeira foto que vale para o que está à venda; null se não houver. */
  cover: ImageRecord | null;
}

/** Resumo com os ids das variantes ativas, para a vitrine consultar o estoque. */
export interface ProductSummaryWithVariants extends ProductSummary {
  activeVariantIds: string[];
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** O que outros módulos (carrinho, pedidos) sabem de uma variante, lido do catálogo na hora. */
export interface VariantSnapshot {
  variantId: string;
  sku: string;
  priceCents: number;
  productName: string;
  productSlug: string;
  /** Opção → valor escolhido ("Cor" → "Azul"). */
  selection: Record<string, string>;
  /** Variante ativa de produto publicado: pode ir para o carrinho e ser comprada. */
  purchasable: boolean;
}
