import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { isValidCpf, onlyDigits } from '../../cpf';

/** Aceita com ou sem máscara ("123.456.789-09"); guarda só os dígitos. */
const cpfSchema = z
  .string()
  .max(20)
  .transform(onlyDigits)
  .refine(isValidCpf, { error: 'CPF inválido' });

/** Celular ou fixo brasileiro com DDD: 10 ou 11 dígitos, com ou sem máscara. */
const phoneSchema = z
  .string()
  .max(20)
  .transform(onlyDigits)
  .refine((digits) => /^\d{10,11}$/.test(digits), { error: 'telefone inválido (DDD + número)' });

export class UpdateProfileDto extends createZodDto(
  z
    .strictObject({
      name: z.string().trim().min(1).max(120),
      // null apaga o campo.
      phone: phoneSchema.nullable(),
      document: cpfSchema.nullable(),
    })
    .partial()
    .refine((v) => Object.keys(v).length > 0, { error: 'informe ao menos um campo' }),
) {}

export class ListCustomersQueryDto extends createZodDto(
  z.strictObject({
    cursor: z.uuid().optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  }),
) {}

export class SetStatusDto extends createZodDto(
  z.strictObject({ status: z.enum(['ACTIVE', 'DISABLED']) }),
) {}
