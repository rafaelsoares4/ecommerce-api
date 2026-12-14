import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { slugSchema } from '../../slug';
import { PRODUCT_STATUSES, same } from '../catalog-rules';

const skuSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9._-]{0,63}$/, 'use letras, números, ponto, hífen ou sublinhado (até 64)');

/** Centavos inteiros; o teto (R$ 1 milhão) barra erro de digitação e estouro em somas. */
const priceCentsSchema = z.number().int().min(0).max(100_000_000);
/** Um produto tem no máximo 3 dimensões de variação (Cor, Tamanho, Material). */
const MAX_OPTIONS = 3;

/** Sem "=" e "|": são os separadores do optionsKey ("Cor=Azul|Tamanho=M"). */
const optionTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(50)
  .regex(/^[^=|]+$/, 'não use "=" nem "|"');

/**
 * Escolha de cada opção ({ Cor: 'Azul' }). As chaves são conferidas antes do trim do record,
 * que juntaria " Cor " e "Cor" guardando só o último valor; "cor" e "Cor" também são a mesma opção.
 */
const selectionSchema = z
  .record(z.string(), z.string())
  // Antes da checagem de duplicatas, que é quadrática: sem este teto, milhares de chaves
  // num corpo pequeno travariam o event loop por segundos.
  .refine((selection) => Object.keys(selection).length <= MAX_OPTIONS, {
    error: `no máximo ${MAX_OPTIONS} opções`,
    abort: true,
  })
  .refine(
    (selection) => {
      const keys = Object.keys(selection);
      return keys.every(
        (key, i) => keys.findIndex((other) => same(other.trim(), key.trim())) === i,
      );
    },
    { error: 'opção escolhida mais de uma vez' },
  )
  .pipe(z.record(optionTextSchema, optionTextSchema));

const VariantSchema = z.object({
  sku: skuSchema,
  priceCents: priceCentsSchema,
  options: selectionSchema.default({}),
});

export const CreateProductSchema = z.object({
  name: z.string().trim().min(1).max(200),
  slug: slugSchema.optional(),
  description: z.string().trim().max(5000).default(''),
  categoryId: z.uuid(),
  // Limites de tamanho: um pedido não pode gerar milhares de linhas numa transação.
  options: z
    .array(z.object({ name: optionTextSchema, values: z.array(optionTextSchema).min(1).max(50) }))
    .max(MAX_OPTIONS)
    .default([]),
  variants: z.array(VariantSchema).min(1).max(100),
});
export class CreateProductDto extends createZodDto(CreateProductSchema) {}

export const UpdateProductSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    slug: slugSchema,
    description: z.string().trim().max(5000),
    categoryId: z.uuid(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'informe ao menos um campo');
export class UpdateProductDto extends createZodDto(UpdateProductSchema) {}

export class AddVariantDto extends createZodDto(VariantSchema) {}

export class UpdateVariantDto extends createZodDto(z.object({ priceCents: priceCentsSchema })) {}

const pagination = {
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
};

export class ListProductsQueryDto extends createZodDto(
  z.object({ category: slugSchema.optional(), ...pagination }),
) {}

export class AdminListProductsQueryDto extends createZodDto(
  z.object({
    category: slugSchema.optional(),
    status: z.enum(PRODUCT_STATUSES).optional(),
    ...pagination,
  }),
) {}

export class SlugParamDto extends createZodDto(z.object({ slug: slugSchema })) {}
