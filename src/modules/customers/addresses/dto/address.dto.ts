import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { onlyDigits } from '../../cpf';

export const UFS = [
  'AC',
  'AL',
  'AP',
  'AM',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MT',
  'MS',
  'MG',
  'PA',
  'PB',
  'PR',
  'PE',
  'PI',
  'RJ',
  'RN',
  'RS',
  'RO',
  'RR',
  'SC',
  'SP',
  'SE',
  'TO',
] as const;

const text = (max: number) => z.string().trim().min(1).max(max);

const fields = {
  recipient: text(120),
  /** CEP com ou sem hífen; guarda os 8 dígitos. */
  zipCode: z
    .string()
    .max(10)
    .transform(onlyDigits)
    .refine((digits) => /^\d{8}$/.test(digits), { error: 'CEP inválido' }),
  street: text(200),
  number: text(20),
  complement: z.string().trim().max(100).nullable(),
  district: text(100),
  city: text(100),
  state: z
    .string()
    .trim()
    .toUpperCase()
    .pipe(z.enum(UFS, { error: 'UF inválida' })),
  isDefault: z.boolean(),
};

export class CreateAddressDto extends createZodDto(
  z.strictObject({
    ...fields,
    complement: fields.complement.optional(),
    isDefault: fields.isDefault.optional(),
  }),
) {}

export class UpdateAddressDto extends createZodDto(
  z
    .strictObject(fields)
    .partial()
    .refine((v) => Object.keys(v).length > 0, { error: 'informe ao menos um campo' }),
) {}
