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

/**
 * IPs ou faixas (CIDR) dos proxies que podem informar o IP do cliente, separados por vírgula.
 * Só IPv4, porque a API escuta em 0.0.0.0. Faixa maior que /8 é recusada: confiar em quase toda
 * a internet deixaria qualquer um inventar o próprio IP e escapar dos limites.
 */
const trustedProxiesSchema = z
  .string()
  .default('')
  .transform((list) => (list.trim() ? list.split(',').map((address) => address.trim()) : []))
  .pipe(
    z.array(
      z
        .union([z.ipv4(), z.cidrv4()], {
          error: 'use IPv4 ou faixa IPv4 (ex.: 10.0.0.5, 10.0.1.0/24)',
        })
        .refine((address) => Number(address.split('/')[1] ?? 32) >= 8, {
          error: 'faixa ampla demais: use de /8 a /32',
        }),
    ),
  );

const variables = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3333),
  /** Vazio (padrão): a API recebe a conexão direto, e o IP do cliente é o do socket. */
  TRUSTED_PROXIES: trustedProxiesSchema,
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
  /** Armazenamento das fotos, compatível com S3. */
  STORAGE_ENDPOINT: z.url({ protocol: /^https?$/ }),
  STORAGE_REGION: z.string().min(1).default('us-east-1'),
  STORAGE_BUCKET: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/, 'use de 3 a 63 letras minúsculas, números e hífen')
    .default('product-images'),
  STORAGE_ACCESS_KEY_ID: z.string().min(1),
  STORAGE_SECRET_ACCESS_KEY: z.string().min(16, 'use ao menos 16 caracteres'),
  /** Endereço público do bucket, de onde o navegador lê as fotos: vira `<endereço>/<arquivo>`. */
  IMAGES_PUBLIC_URL: z
    .url({ protocol: /^https?$/ })
    .regex(/^[^?#]+$/, 'use só o endereço, sem ? nem #')
    .transform((url) => url.replace(/\/+$/, '')),
  // Segredo HMAC dos access tokens (HS256): aleatório, com ao menos 256 bits (OWASP).
  JWT_SECRET: z
    .string()
    .min(32, 'use ao menos 32 caracteres')
    .refine((secret) => secret !== JWT_SECRET_PLACEHOLDER, {
      error: 'troque o valor de exemplo do .env.example (gere com: openssl rand -hex 32)',
    }),
});

/**
 * Sem TLS, a chave do gateway iria em claro, e alguém no caminho poderia responder "pago"; no
 * armazenamento, poderia trocar as fotos.
 */
const HTTPS_IN_PRODUCTION = [
  'PAYMENT_GATEWAY_URL',
  'STORAGE_ENDPOINT',
  'IMAGES_PUBLIC_URL',
] as const;

export const envSchema = variables.superRefine((env, ctx) => {
  if (env.NODE_ENV !== 'production') return;
  for (const name of HTTPS_IN_PRODUCTION) {
    if (!env[name].startsWith('https:')) {
      ctx.addIssue({ code: 'custom', path: [name], message: 'em produção, use https' });
    }
  }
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
