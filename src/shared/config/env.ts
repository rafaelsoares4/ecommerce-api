import { z } from 'zod';

/** Valor de exemplo do .env.example. Está no repositório, então nunca pode valer como segredo. */
export const JWT_SECRET_PLACEHOLDER = 'troque-por-um-segredo-com-pelo-menos-32-caracteres';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3333),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  // Segredo HMAC dos access tokens (HS256): aleatório, com ao menos 256 bits (OWASP).
  JWT_SECRET: z
    .string()
    .min(32, 'use ao menos 32 caracteres')
    .refine((secret) => secret !== JWT_SECRET_PLACEHOLDER, {
      error: 'troque o valor de exemplo do .env.example (gere com: openssl rand -hex 32)',
    }),
});

export type Env = z.infer<typeof envSchema>;

/** Valida as variáveis na subida da aplicação: falha cedo, com a lista do que está errado. */
export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    throw new Error(`Variáveis de ambiente inválidas:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
