import 'dotenv/config';
import { z } from 'zod';
import { GatewaySimulator } from './simulator';

/**
 *   npm run gateway
 *
 * Usa a mesma chave e o mesmo segredo do .env da API (com mais de um segredo, o primeiro).
 */
async function main(): Promise<void> {
  const env = z
    .object({
      PAYMENT_GATEWAY_URL: z.url(),
      PAYMENT_GATEWAY_API_KEY: z.string().min(32),
      PAYMENT_WEBHOOK_SECRETS: z.string().min(32),
      PORT: z.coerce.number().int().positive().default(3333),
    })
    .safeParse(process.env);
  if (!env.success) {
    console.error(`Variáveis inválidas:\n${z.prettifyError(env.error)}`);
    process.exitCode = 1;
    return;
  }
  const { data } = env;
  const simulator = new GatewaySimulator({
    apiKey: data.PAYMENT_GATEWAY_API_KEY,
    webhookSecret: data.PAYMENT_WEBHOOK_SECRETS.split(',')[0].trim(),
    webhookUrl: `http://127.0.0.1:${data.PORT}/webhooks/payments`,
  });
  const port = Number(new URL(data.PAYMENT_GATEWAY_URL).port || 80);
  console.log(`Gateway simulado em ${await simulator.listen(port)}`);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => void simulator.close());
  }
}

void main();
