import { DomainError } from '../../../shared/errors/application-errors';
import {
  assertCanArchiveVariant,
  assertValidOptions,
  assertValidVariants,
  canonicalSelection,
  combinationKey,
  nextProductStatus,
  variantLabel,
  type OptionInput,
  type VariantInput,
} from './catalog-rules';

const options: OptionInput[] = [
  { name: 'Cor', values: ['Azul', 'Preto'] },
  { name: 'Tamanho', values: ['P', 'M'] },
];
const variant = (sku: string, selection: Record<string, string>): VariantInput => ({
  sku,
  priceCents: 5990,
  options: selection,
});

describe('assertValidOptions', () => {
  it('aceita opções e valores distintos', () => {
    expect(() => assertValidOptions(options)).not.toThrow();
  });

  it('recusa opção repetida, sem diferenciar maiúsculas e acentos', () => {
    expect(() =>
      assertValidOptions([
        { name: 'Cor', values: ['Azul'] },
        { name: 'cór', values: ['Preto'] },
      ]),
    ).toThrow(/Opção repetida/);
  });

  it('recusa valor repetido dentro da mesma opção', () => {
    expect(() => assertValidOptions([{ name: 'Tamanho', values: ['M', 'm'] }])).toThrow(
      /Valor repetido na opção Tamanho/,
    );
  });
});

describe('assertValidVariants', () => {
  it('aceita combinações válidas, sem exigir todas as combinações possíveis', () => {
    expect(() =>
      assertValidVariants(options, [
        variant('CAM-AZ-P', { Cor: 'Azul', Tamanho: 'P' }),
        variant('CAM-PR-M', { Cor: 'Preto', Tamanho: 'M' }),
      ]),
    ).not.toThrow();
  });

  it('aceita um produto sem opções com uma única variante', () => {
    expect(() => assertValidVariants([], [variant('CANECA', {})])).not.toThrow();
  });

  it.each([
    ['sem variantes', options, [], /ao menos uma variante/],
    ['duas variantes sem opções', [], [variant('A', {}), variant('B', {})], /única variante/],
    [
      'SKU repetido',
      options,
      [variant('X', { Cor: 'Azul', Tamanho: 'P' }), variant('X', { Cor: 'Preto', Tamanho: 'P' })],
      /SKU repetido: X/,
    ],
    ['opção faltando', options, [variant('X', { Cor: 'Azul' })], /não escolheu: Tamanho/],
    [
      'opção que o produto não tem',
      options,
      [variant('X', { Cor: 'Azul', Tamanho: 'P', Gola: 'V' })],
      /opções que o produto não tem: Gola/,
    ],
    [
      'valor fora da lista',
      options,
      [variant('X', { Cor: 'Verde', Tamanho: 'P' })],
      /"Verde", que não é um valor de Cor/,
    ],
    [
      'combinação repetida',
      options,
      [variant('A', { Cor: 'Azul', Tamanho: 'P' }), variant('B', { Tamanho: 'P', Cor: 'Azul' })],
      /Combinação repetida: Azul \/ P/,
    ],
  ])('recusa %s', (_, opts, variants, message) => {
    expect(() => assertValidVariants(opts, variants)).toThrow(message);
  });
});

describe('canonicalSelection', () => {
  it('usa a grafia cadastrada da opção e do valor, sem diferenciar maiúsculas e acentos', () => {
    const withAccent: OptionInput[] = [{ name: 'Cor', values: ['Azul', 'Limão'] }];
    expect(canonicalSelection(withAccent, { cor: 'AZUL' })).toEqual({ Cor: 'Azul' });
    expect(canonicalSelection(withAccent, { Cor: 'limao' })).toEqual({ Cor: 'Limão' });
  });

  it('mantém como veio o valor novo e a opção que o produto não tem', () => {
    expect(canonicalSelection(options, { Cor: 'Verde', Material: 'Couro' })).toEqual({
      Cor: 'Verde',
      Material: 'Couro',
    });
  });

  it('recusa a mesma opção escolhida duas vezes em grafias diferentes', () => {
    expect(() => canonicalSelection(options, { Cor: 'Azul', cor: 'Preto', Tamanho: 'P' })).toThrow(
      new DomainError('Opção escolhida mais de uma vez: Cor'),
    );
  });

  it('nomes que existem no protótipo de objetos são texto comum', () => {
    const proto: OptionInput[] = [{ name: 'constructor', values: ['a'] }];
    expect(canonicalSelection(proto, { constructor: 'A' })).toEqual({ constructor: 'a' });
    expect(canonicalSelection(options, { toString: 'x' })).toEqual({ toString: 'x' });
  });

  it('a mesma combinação em outra grafia gera a mesma chave', () => {
    const a = canonicalSelection(options, { Cor: 'Azul', Tamanho: 'P' });
    const b = canonicalSelection(options, { cor: 'azul', tamanho: 'p' });
    expect(combinationKey(b)).toBe(combinationKey(a));
  });
});

describe('combinationKey e variantLabel', () => {
  it('a chave independe da ordem em que as opções chegam', () => {
    expect(combinationKey({ Tamanho: 'M', Cor: 'Azul' })).toBe('Cor=Azul|Tamanho=M');
    expect(combinationKey({})).toBe('');
  });

  it('o rótulo segue a ordem das opções do produto', () => {
    expect(variantLabel(['Cor', 'Tamanho'], { Tamanho: 'M', Cor: 'Azul' })).toBe('Azul / M');
    expect(variantLabel([], {})).toBe('Padrão');
  });
});

describe('nextProductStatus', () => {
  it.each([
    ['DRAFT', 'publish', 'ACTIVE'],
    ['ACTIVE', 'unpublish', 'DRAFT'],
    ['DRAFT', 'archive', 'ARCHIVED'],
    ['ACTIVE', 'archive', 'ARCHIVED'],
    ['ARCHIVED', 'restore', 'DRAFT'],
  ] as const)('%s + %s → %s', (from, transition, to) => {
    expect(nextProductStatus(from, transition, 1)).toBe(to);
  });

  it.each([
    ['ACTIVE', 'publish'],
    ['ARCHIVED', 'publish'],
    ['DRAFT', 'unpublish'],
    ['ARCHIVED', 'archive'],
    ['DRAFT', 'restore'],
  ] as const)('recusa %s + %s', (from, transition) => {
    expect(() => nextProductStatus(from, transition, 1)).toThrow(DomainError);
  });

  it('não publica sem variante ativa', () => {
    expect(() => nextProductStatus('DRAFT', 'publish', 0)).toThrow(/sem variantes ativas/);
  });
});

describe('assertCanArchiveVariant', () => {
  it('arquiva quando o produto ativo ainda fica com outra variante ativa', () => {
    expect(() => assertCanArchiveVariant('ACTIVE', 'ACTIVE', 2)).not.toThrow();
  });

  it('arquiva a última variante de um rascunho', () => {
    expect(() => assertCanArchiveVariant('DRAFT', 'ACTIVE', 1)).not.toThrow();
  });

  it('recusa arquivar a última variante ativa de um produto publicado', () => {
    expect(() => assertCanArchiveVariant('ACTIVE', 'ACTIVE', 1)).toThrow(/última variante ativa/);
  });

  it('recusa arquivar de novo', () => {
    expect(() => assertCanArchiveVariant('DRAFT', 'ARCHIVED', 3)).toThrow(/já está arquivada/);
  });
});
