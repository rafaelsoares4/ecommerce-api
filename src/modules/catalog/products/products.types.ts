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
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
