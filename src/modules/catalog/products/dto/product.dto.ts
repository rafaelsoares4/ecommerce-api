import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { slugSchema } from '../../slug';

const skuSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9._-]{0,63}$/, 'use letras, números, ponto, hífen ou sublinhado (até 64)');

/** Centavos inteiros; o teto (R$ 1 milhão) barra erro de digitação e estouro em somas. */
const priceCentsSchema = z.number().int().min(0).max(100_000_000);
const optionTextSchema = z.string().trim().min(1).max(50);

const VariantSchema = z.object({
  sku: skuSchema,
  priceCents: priceCentsSchema,
  options: z.record(optionTextSchema, optionTextSchema).default({}),
});

export const CreateProductSchema = z.object({
  name: z.string().trim().min(1).max(200),
  slug: slugSchema.optional(),
  description: z.string().trim().max(5000).default(''),
  categoryId: z.uuid(),
  // Limites de tamanho: um pedido não pode gerar milhares de linhas numa transação.
  options: z
    .array(z.object({ name: optionTextSchema, values: z.array(optionTextSchema).min(1).max(50) }))
    .max(3)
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
    status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']).optional(),
    ...pagination,
  }),
) {}

export class SlugParamDto extends createZodDto(z.object({ slug: slugSchema })) {}
