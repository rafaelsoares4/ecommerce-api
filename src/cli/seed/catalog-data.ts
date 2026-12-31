import type { CreateCategoryDto } from '../../modules/catalog/categories/dto/category.dto';
import type { CreateProductDto } from '../../modules/catalog/products/dto/product.dto';

/** Categoria de exemplo. A raiz vem antes das subcategorias dela. */
export interface SeedCategory extends Pick<CreateCategoryDto, 'name'> {
  slug: string;
  /** Slug da categoria-pai. */
  parent?: string;
}

type SeedVariant = CreateProductDto['variants'][number] & { stock: number };

export interface SeedProduct extends Omit<CreateProductDto, 'slug' | 'categoryId' | 'variants'> {
  slug: string;
  /** Slug da categoria. */
  category: string;
  variants: SeedVariant[];
}

export const SEED_CATEGORIES: readonly SeedCategory[] = [
  { slug: 'mesa', name: 'Mesa' },
  { slug: 'prateleiras', name: 'Prateleiras', parent: 'mesa' },
  { slug: 'suportes', name: 'Suportes', parent: 'mesa' },
  { slug: 'acessorios', name: 'Acessórios' },
  { slug: 'tapetes-e-apoios', name: 'Tapetes e apoios', parent: 'acessorios' },
  { slug: 'organizadores', name: 'Organizadores', parent: 'acessorios' },
  { slug: 'iluminacao', name: 'Iluminação' },
  { slug: 'escrita', name: 'Escrita' },
];

const WOODS = { name: 'Madeira', values: ['Nogueira', 'Carvalho', 'Preto'] };

/**
 * Produtos fictícios. A vitrine lista os mais novos primeiro, então o último daqui abre a loja.
 * O estoque cobre as três situações: disponível, últimas unidades (até 3) e esgotado.
 */
export const SEED_PRODUCTS: readonly SeedProduct[] = [
  {
    slug: 'caderno-pautado',
    name: 'Caderno pautado',
    category: 'escrita',
    description:
      'Capa dura em tecido azul, 160 páginas pautadas e costura que abre reta na mesa. Formato 14 x 21 cm.',
    options: [],
    variants: [{ sku: 'CAD-PAU', priceCents: 7900, stock: 60, options: {} }],
  },
  {
    slug: 'caneta-de-mesa',
    name: 'Caneta de mesa',
    category: 'escrita',
    description:
      'Corpo em alumínio com base pesada, para ficar sempre no mesmo lugar. Usa carga padrão de 0,7 mm.',
    options: [{ name: 'Cor', values: ['Preto', 'Azul'] }],
    variants: [
      { sku: 'CAN-PRE', priceCents: 18900, stock: 25, options: { Cor: 'Preto' } },
      { sku: 'CAN-AZU', priceCents: 18900, stock: 2, options: { Cor: 'Azul' } },
    ],
  },
  {
    slug: 'bandeja-organizadora',
    name: 'Bandeja organizadora',
    category: 'organizadores',
    description:
      'Três divisões para cabos, chaves e o que costuma se espalhar. Fundo em feltro, 28 x 14 cm.',
    options: [{ name: 'Madeira', values: ['Nogueira', 'Carvalho'] }],
    variants: [
      { sku: 'BAN-ORG-NOG', priceCents: 22900, stock: 0, options: { Madeira: 'Nogueira' } },
      { sku: 'BAN-ORG-CAR', priceCents: 21900, stock: 0, options: { Madeira: 'Carvalho' } },
    ],
  },
  {
    slug: 'porta-canetas',
    name: 'Porta-canetas',
    category: 'organizadores',
    description:
      'Um bloco de madeira maciça com o interior forrado, para canetas, tesoura e régua. 9 x 9 x 10 cm.',
    options: [WOODS],
    variants: [
      { sku: 'POR-CAN-NOG', priceCents: 14900, stock: 30, options: { Madeira: 'Nogueira' } },
      { sku: 'POR-CAN-CAR', priceCents: 13900, stock: 18, options: { Madeira: 'Carvalho' } },
      { sku: 'POR-CAN-PRE', priceCents: 14900, stock: 3, options: { Madeira: 'Preto' } },
    ],
  },
  {
    slug: 'apoio-de-pulso',
    name: 'Apoio de pulso',
    category: 'tapetes-e-apoios',
    description:
      'Couro macio sobre base de madeira, na altura de um teclado baixo. Não escorrega e envelhece bem.',
    options: [
      { name: 'Madeira', values: ['Nogueira', 'Carvalho'] },
      { name: 'Tamanho', values: ['Compacto', 'Completo'] },
    ],
    variants: [
      {
        sku: 'APO-NOG-CMP',
        priceCents: 19900,
        stock: 14,
        options: { Madeira: 'Nogueira', Tamanho: 'Compacto' },
      },
      {
        sku: 'APO-NOG-FUL',
        priceCents: 23900,
        stock: 9,
        options: { Madeira: 'Nogueira', Tamanho: 'Completo' },
      },
      {
        sku: 'APO-CAR-CMP',
        priceCents: 18900,
        stock: 1,
        options: { Madeira: 'Carvalho', Tamanho: 'Compacto' },
      },
      {
        sku: 'APO-CAR-FUL',
        priceCents: 22900,
        stock: 0,
        options: { Madeira: 'Carvalho', Tamanho: 'Completo' },
      },
    ],
  },
  {
    slug: 'tapete-de-mesa',
    name: 'Tapete de mesa',
    category: 'tapetes-e-apoios',
    description:
      'Feltro de lã com base de cortiça: abafa o som do teclado e protege o tampo. Espessura de 4 mm.',
    options: [
      { name: 'Cor', values: ['Grafite', 'Azul'] },
      { name: 'Tamanho', values: ['60 x 30 cm', '90 x 40 cm'] },
    ],
    variants: [
      {
        sku: 'TAP-GRA-60',
        priceCents: 24900,
        stock: 22,
        options: { Cor: 'Grafite', Tamanho: '60 x 30 cm' },
      },
      {
        sku: 'TAP-GRA-90',
        priceCents: 34900,
        stock: 16,
        options: { Cor: 'Grafite', Tamanho: '90 x 40 cm' },
      },
      {
        sku: 'TAP-AZU-60',
        priceCents: 24900,
        stock: 0,
        options: { Cor: 'Azul', Tamanho: '60 x 30 cm' },
      },
      {
        sku: 'TAP-AZU-90',
        priceCents: 34900,
        stock: 7,
        options: { Cor: 'Azul', Tamanho: '90 x 40 cm' },
      },
    ],
  },
  {
    slug: 'base-para-celular',
    name: 'Base para celular',
    category: 'suportes',
    description:
      'Segura o celular em pé ou deitado, com passagem para o cabo atrás. Base com peso para não tombar.',
    options: [WOODS],
    variants: [
      { sku: 'BAS-CEL-NOG', priceCents: 17900, stock: 28, options: { Madeira: 'Nogueira' } },
      { sku: 'BAS-CEL-CAR', priceCents: 16900, stock: 20, options: { Madeira: 'Carvalho' } },
      { sku: 'BAS-CEL-PRE', priceCents: 17900, stock: 11, options: { Madeira: 'Preto' } },
    ],
  },
  {
    slug: 'suporte-para-fone',
    name: 'Suporte para fone',
    category: 'suportes',
    description:
      'Haste de madeira curvada e base de aço, com apoio largo que não marca a espuma do fone. Altura de 27 cm.',
    options: [WOODS],
    variants: [
      { sku: 'SUP-FON-NOG', priceCents: 27900, stock: 12, options: { Madeira: 'Nogueira' } },
      { sku: 'SUP-FON-CAR', priceCents: 26900, stock: 3, options: { Madeira: 'Carvalho' } },
      { sku: 'SUP-FON-PRE', priceCents: 27900, stock: 0, options: { Madeira: 'Preto' } },
    ],
  },
  {
    slug: 'suporte-para-notebook',
    name: 'Suporte para notebook',
    category: 'suportes',
    description:
      'Sobe a tela até a altura dos olhos e deixa o ar passar por baixo. Para notebooks de 13 a 16 polegadas.',
    options: [WOODS],
    variants: [
      { sku: 'SUP-NOT-NOG', priceCents: 38900, stock: 15, options: { Madeira: 'Nogueira' } },
      { sku: 'SUP-NOT-CAR', priceCents: 36900, stock: 10, options: { Madeira: 'Carvalho' } },
      { sku: 'SUP-NOT-PRE', priceCents: 38900, stock: 6, options: { Madeira: 'Preto' } },
    ],
  },
  {
    slug: 'bandeja-para-teclado',
    name: 'Bandeja para teclado',
    category: 'organizadores',
    description:
      'Encaixa o teclado numa moldura de madeira e dá a ele um lugar fixo na mesa. Para teclados de até 42 cm.',
    options: [WOODS],
    variants: [
      { sku: 'BAN-TEC-NOG', priceCents: 31900, stock: 13, options: { Madeira: 'Nogueira' } },
      { sku: 'BAN-TEC-CAR', priceCents: 29900, stock: 17, options: { Madeira: 'Carvalho' } },
      { sku: 'BAN-TEC-PRE', priceCents: 31900, stock: 2, options: { Madeira: 'Preto' } },
    ],
  },
  {
    slug: 'luminaria-de-mesa',
    name: 'Luminária de mesa',
    category: 'iluminacao',
    description:
      'Braço articulado em aço, com detalhe de madeira e luz quente regulável em três níveis. Bivolt.',
    options: [{ name: 'Cor', values: ['Preto', 'Branco', 'Azul'] }],
    variants: [
      { sku: 'LUM-PRE', priceCents: 42900, stock: 19, options: { Cor: 'Preto' } },
      { sku: 'LUM-BRA', priceCents: 42900, stock: 8, options: { Cor: 'Branco' } },
      { sku: 'LUM-AZU', priceCents: 44900, stock: 3, options: { Cor: 'Azul' } },
    ],
  },
  {
    slug: 'prateleira-de-mesa',
    name: 'Prateleira de mesa',
    category: 'prateleiras',
    description:
      'Levanta o monitor e abre espaço embaixo para o teclado, os papéis e o que mais precisar sumir da vista. Madeira maciça, pés de aço e bandeja de alumínio. Suporta até 25 kg.',
    options: [WOODS, { name: 'Tamanho', values: ['90 cm', '120 cm'] }],
    variants: [
      {
        sku: 'PRA-NOG-90',
        priceCents: 61900,
        stock: 12,
        options: { Madeira: 'Nogueira', Tamanho: '90 cm' },
      },
      {
        sku: 'PRA-NOG-120',
        priceCents: 74900,
        stock: 3,
        options: { Madeira: 'Nogueira', Tamanho: '120 cm' },
      },
      {
        sku: 'PRA-CAR-90',
        priceCents: 58900,
        stock: 10,
        options: { Madeira: 'Carvalho', Tamanho: '90 cm' },
      },
      {
        sku: 'PRA-CAR-120',
        priceCents: 71900,
        stock: 8,
        options: { Madeira: 'Carvalho', Tamanho: '120 cm' },
      },
      {
        sku: 'PRA-PRE-90',
        priceCents: 61900,
        stock: 5,
        options: { Madeira: 'Preto', Tamanho: '90 cm' },
      },
      {
        sku: 'PRA-PRE-120',
        priceCents: 74900,
        stock: 0,
        options: { Madeira: 'Preto', Tamanho: '120 cm' },
      },
    ],
  },
];
