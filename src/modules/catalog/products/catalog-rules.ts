import { DomainError } from '../../../shared/errors/application-errors';

/**
 * Regras do catálogo em funções puras: sem banco nem Nest, testadas isoladamente.
 * O serviço as chama antes de gravar; o banco tem as restrições únicas como segunda linha.
 */

export const PRODUCT_STATUSES = ['DRAFT', 'ACTIVE', 'ARCHIVED'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];
export type VariantStatus = 'ACTIVE' | 'ARCHIVED';
export type ProductTransition = 'publish' | 'unpublish' | 'archive' | 'restore';

export interface OptionInput {
  name: string;
  values: string[];
}

export interface VariantInput {
  sku: string;
  priceCents: number;
  /** Valor escolhido para cada opção do produto: { Cor: 'Azul', Tamanho: 'M' }. */
  options: Record<string, string>;
}

/** Mesmo texto sem diferenciar maiúsculas e acentos ("azul" = "Azul", "limao" = "Limão"). */
export const same = (a: string, b: string) =>
  a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }) === 0;

function firstDuplicate(items: string[]): string | undefined {
  return items.find((item, i) => items.findIndex((other) => same(other, item)) !== i);
}

/** Opções sem nome repetido, e cada opção sem valor repetido (sem diferenciar maiúsculas e acentos). */
export function assertValidOptions(options: OptionInput[]): void {
  const repeatedName = firstDuplicate(options.map((o) => o.name));
  if (repeatedName) throw new DomainError(`Opção repetida: ${repeatedName}`);

  for (const option of options) {
    const repeatedValue = firstDuplicate(option.values);
    if (repeatedValue) {
      throw new DomainError(`Valor repetido na opção ${option.name}: ${repeatedValue}`);
    }
  }
}

/**
 * Troca o nome de cada opção escolhida e o valor escolhido pela grafia já cadastrada
 * ("azul" → "Azul"), sem diferenciar maiúsculas e acentos, como o assertValidOptions.
 * Assim a mesma cor não vira dois valores nem duas variantes. O que não existe fica como veio.
 */
export function canonicalSelection(
  options: OptionInput[],
  selection: Record<string, string>,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(selection)) {
    const option = options.find((o) => same(o.name, name));
    const key = option?.name ?? name;
    // hasOwn, não `in`: nomes como "constructor" existem no protótipo de qualquer objeto.
    if (Object.hasOwn(result, key))
      throw new DomainError(`Opção escolhida mais de uma vez: ${key}`);
    result[key] = option?.values.find((v) => same(v, value)) ?? value;
  }
  return result;
}

/** A variante escolhe exatamente um valor para cada opção, e nada além delas. */
export function assertSelectionCoversOptions(optionNames: string[], variant: VariantInput): void {
  const chosen = Object.keys(variant.options);
  const missing = optionNames.filter((name) => !chosen.includes(name));
  const unknown = chosen.filter((name) => !optionNames.includes(name));
  if (missing.length) {
    throw new DomainError(`A variante ${variant.sku} não escolheu: ${missing.join(', ')}`);
  }
  if (unknown.length) {
    throw new DomainError(
      `A variante ${variant.sku} usa opções que o produto não tem: ${unknown.join(', ')}`,
    );
  }
}

/** Valida as variantes de um produto novo contra as opções declaradas. */
export function assertValidVariants(options: OptionInput[], variants: VariantInput[]): void {
  if (variants.length === 0) throw new DomainError('O produto precisa de ao menos uma variante');
  if (options.length === 0 && variants.length > 1) {
    throw new DomainError('Um produto sem opções tem uma única variante');
  }

  const repeatedSku = firstDuplicate(variants.map((v) => v.sku));
  if (repeatedSku) throw new DomainError(`SKU repetido: ${repeatedSku}`);

  const combinations = new Set<string>();
  for (const variant of variants) {
    assertSelectionCoversOptions(
      options.map((o) => o.name),
      variant,
    );
    for (const option of options) {
      if (!option.values.includes(variant.options[option.name])) {
        throw new DomainError(
          `A variante ${variant.sku} usa "${variant.options[option.name]}", que não é um valor de ${option.name}`,
        );
      }
    }
    const key = combinationKey(variant.options);
    if (combinations.has(key))
      throw new DomainError(
        `Combinação repetida: ${variantLabel(
          options.map((o) => o.name),
          variant.options,
        )}`,
      );
    combinations.add(key);
  }
}

/** Identidade da combinação, independente da ordem: "Cor=Azul|Tamanho=M". Vazia sem opções. */
export function combinationKey(selection: Record<string, string>): string {
  return Object.entries(selection)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, value]) => `${name}=${value}`)
    .join('|');
}

/** Rótulo para exibição, na ordem das opções do produto: "Azul / M". */
export function variantLabel(optionNames: string[], selection: Record<string, string>): string {
  return optionNames.length ? optionNames.map((name) => selection[name]).join(' / ') : 'Padrão';
}

const TRANSITIONS: Record<
  ProductTransition,
  { from: ProductStatus[]; to: ProductStatus; verb: string }
> = {
  publish: { from: ['DRAFT'], to: 'ACTIVE', verb: 'publicar' },
  unpublish: { from: ['ACTIVE'], to: 'DRAFT', verb: 'despublicar' },
  archive: { from: ['DRAFT', 'ACTIVE'], to: 'ARCHIVED', verb: 'arquivar' },
  restore: { from: ['ARCHIVED'], to: 'DRAFT', verb: 'restaurar' },
};

/** Máquina de estados do produto. Um produto ativo precisa de ao menos uma variante ativa. */
export function nextProductStatus(
  current: ProductStatus,
  transition: ProductTransition,
  activeVariants: number,
): ProductStatus {
  const rule = TRANSITIONS[transition];
  if (!rule.from.includes(current)) {
    throw new DomainError(`Não é possível ${rule.verb} um produto com status ${current}`);
  }
  if (rule.to === 'ACTIVE' && activeVariants === 0) {
    throw new DomainError('Não é possível publicar um produto sem variantes ativas');
  }
  return rule.to;
}

/** Arquivar a última variante ativa deixaria um produto ativo sem nada à venda. */
export function assertCanArchiveVariant(
  productStatus: ProductStatus,
  variantStatus: VariantStatus,
  activeVariants: number,
): void {
  if (variantStatus === 'ARCHIVED') throw new DomainError('A variante já está arquivada');
  if (productStatus === 'ACTIVE' && activeVariants <= 1) {
    throw new DomainError(
      'Esta é a última variante ativa de um produto publicado: despublique ou arquive o produto antes',
    );
  }
}
