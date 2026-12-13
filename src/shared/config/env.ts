import { z } from 'zod';

/** Valor de exemplo do .env.example. Está no repositório, então nunca pode valer como chave. */
export const ADMIN_API_KEY_PLACEHOLDER = 'troque-por-uma-chave-com-pelo-menos-32-caracteres';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3333),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  // Credencial provisória de administração (header x-api-key), até existir o módulo de auth.
  ADMIN_API_KEY: z
    .string()
    .min(32, 'use ao menos 32 caracteres')
    .refine((key) => key !== ADMIN_API_KEY_PLACEHOLDER, {
      message: 'troque o valor de exemplo do .env.example (gere com: openssl rand -hex 32)',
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
