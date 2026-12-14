import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/** Email normalizado na borda (trim + minúsculas): é assim que o banco o guarda e compara. */
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email('email inválido').max(254));

/**
 * Senha: mínimo de 8 (OWASP/NIST) e teto de 128 caracteres, que barra corpos enormes no hash
 * caro do argon2. Sem regras de composição; espaços contam.
 */
export const passwordSchema = z
  .string()
  .min(8, 'use ao menos 8 caracteres')
  .max(128, 'use no máximo 128 caracteres');

export class RegisterDto extends createZodDto(
  z.strictObject({
    email: emailSchema,
    password: passwordSchema,
    name: z.string().trim().min(1).max(120),
  }),
) {}

export class LoginDto extends createZodDto(
  // Sem as regras do cadastro: uma senha antiga fora da política atual ainda precisa logar.
  z.strictObject({ email: emailSchema, password: z.string().min(1).max(128) }),
) {}

export class RefreshDto extends createZodDto(
  z.strictObject({ refreshToken: z.string().min(1).max(200) }),
) {}
