import { z } from 'zod';

/** Valor de exemplo do .env.example. Está no repositório, então nunca pode valer como segredo. */
export const JWT_SECRET_PLACEHOLDER = 'troque-por-um-segredo-com-pelo-menos-32-caracteres';

/** Segredo aleatório com ao menos 256 bits; os textos de exemplo ("troque-por-...") não valem. */
const secretSchema = z
  .string()
  .min(32, 'use ao menos 32 caracteres')
  .refine((secret) => !secret.startsWith('troque-'), {
    error: 'troque o valor de exemplo (gere com: openssl rand -hex 32)',
  });

const variables = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3333),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  /** Frete de UF sem valor na tabela `shipping_rates`. */
  SHIPPING_DEFAULT_CENTS: z.coerce.number().int().min(0).max(1_000_000).default(1_990),
  /** Subtotal a partir do qual o frete é grátis em qualquer UF. */
  SHIPPING_FREE_ABOVE_CENTS: z.coerce.number().int().min(0).default(29_900),
  /** Desligado, este processo não agenda nem executa os jobs (só atende HTTP). */
  JOBS_ENABLED: z.stringbool().default(true),
  /** Endereço do gateway de pagamento, sem caminho: as rotas partem da raiz. */
  PAYMENT_GATEWAY_URL: z
    .url({ protocol: /^https?$/ })
    .regex(/^[^/]+\/\/[^/?#]+\/?$/, 'use só o endereço, sem caminho'),
  PAYMENT_GATEWAY_API_KEY: secretSchema,
  /** Segredos dos webhooks, separados por vírgula: na troca, o novo e o antigo valem juntos. */
  PAYMENT_WEBHOOK_SECRETS: z
    .string()
    .transform((list) => list.split(',').map((secret) => secret.trim()))
    .pipe(z.array(secretSchema).min(1).max(3)),
  // Segredo HMAC dos access tokens (HS256): aleatório, com ao menos 256 bits (OWASP).
  JWT_SECRET: z
    .string()
    .min(32, 'use ao menos 32 caracteres')
    .refine((secret) => secret !== JWT_SECRET_PLACEHOLDER, {
      error: 'troque o valor de exemplo do .env.example (gere com: openssl rand -hex 32)',
    }),
});

/** Sem TLS, a chave do gateway iria em claro, e alguém no caminho poderia responder "pago". */
export const envSchema = variables.refine(
  (env) => env.NODE_ENV !== 'production' || env.PAYMENT_GATEWAY_URL.startsWith('https:'),
  { path: ['PAYMENT_GATEWAY_URL'], error: 'em produção, use https' },
);

export type Env = z.infer<typeof envSchema>;

/** Valida as variáveis na subida da aplicação: falha cedo, com a lista do que está errado. */
export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    throw new Error(`Variáveis de ambiente inválidas:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
