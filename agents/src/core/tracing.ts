import { homedir } from 'node:os';
import * as agentSdk from '@anthropic-ai/claude-agent-sdk';
import { redactDeep } from './safety.ts';

type Query = typeof agentSdk.query;
const KEYS = ['LANGFUSE_PUBLIC_KEY', 'LANGFUSE_SECRET_KEY', 'LANGFUSE_BASE_URL'] as const;
const SCOPE = '@arizeai/openinference-instrumentation-claude-agent-sdk';

export const tracingEnabled = (env: NodeJS.ProcessEnv) => KEYS.every((key) => Boolean(env[key]));

/**
 * Confere as chaves lendo o projeto no Langfuse. Só manda as próprias chaves, para o endereço
 * configurado, e não gasta uma pergunta para descobrir um erro de digitação.
 */
export async function checkLangfuse(
  env: NodeJS.ProcessEnv,
  request: typeof fetch = fetch,
): Promise<string> {
  const missing = KEYS.filter((key) => !env[key]);
  if (missing.length) return `Langfuse desligado: falta ${missing.join(', ')} em agents/.env`;
  const url = new URL('/api/public/projects', env.LANGFUSE_BASE_URL);
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !local) throw new Error('LANGFUSE_BASE_URL precisa ser https');
  const keys = Buffer.from(`${env.LANGFUSE_PUBLIC_KEY}:${env.LANGFUSE_SECRET_KEY}`);
  const response = await request(url, {
    headers: { authorization: `Basic ${keys.toString('base64')}` },
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`O Langfuse recusou as chaves (HTTP ${response.status})`);
  return `Langfuse ligado em ${url.host}. A próxima pergunta já gera um trace.`;
}

/** O trace sai da máquina: sem segredos e sem a pasta pessoal, que traz o nome de usuário. */
export function maskTrace<T>(data: T, home = homedir()): T {
  const text = JSON.stringify(redactDeep(data));
  return text === undefined ? data : (JSON.parse(text.replaceAll(home, '~')) as T);
}

interface Span {
  attributes: object;
  events: { attributes?: object }[];
  status: { message?: string };
}

/**
 * Limpa o trace antes do envio, por isso vem primeiro na lista. A opção `mask` do Langfuse não serve:
 * medido na 6.3.0, ela não alcança os campos desta instrumentação. E o filtro do modelo também não
 * vale aqui, porque os hooks recebem o resultado original da ferramenta.
 */
export const maskProcessor = {
  onStart: () => undefined,
  onEnd(span: Span): void {
    for (const target of [span, ...span.events]) {
      if (target.attributes) Object.assign(target.attributes, maskTrace(target.attributes));
    }
    if (span.status.message) span.status.message = maskTrace(span.status.message);
  },
  forceFlush: () => Promise.resolve(),
  shutdown: () => Promise.resolve(),
};

/** O trace é acessório: se o envio falhar, avisa e não derruba uma resposta já paga. */
export async function warnOnFailure(
  send: () => Promise<void>,
  warn: (text: string) => void = (text) => process.stderr.write(text),
): Promise<void> {
  try {
    await send();
  } catch (error) {
    warn(`Aviso: o trace não foi enviado ao Langfuse (${String(error)})\n`);
  }
}

/**
 * Com as três variáveis do Langfuse, cada passo do agente vira um trace. Sem elas, nada é carregado
 * nem enviado.
 */
export async function startTracing(
  env: NodeJS.ProcessEnv,
  agent: string,
): Promise<{ query: Query; stop: () => Promise<void> }> {
  if (!tracingEnabled(env)) return { query: agentSdk.query, stop: () => Promise.resolve() };
  const [{ trace }, { NodeSDK }, { LangfuseSpanProcessor, isDefaultExportSpan }, openinference] =
    await Promise.all([
      import('@opentelemetry/api'),
      import('@opentelemetry/sdk-node'),
      import('@langfuse/otel'),
      import('@arizeai/openinference-instrumentation-claude-agent-sdk'),
    ]);
  const sdk = new NodeSDK({
    // Sem isto, vão junto o nome e o id da máquina, o usuário e a linha de comando.
    autoDetectResources: false,
    serviceName: agent,
    spanProcessors: [
      maskProcessor,
      new LangfuseSpanProcessor({
        // Sem o endereço explícito, o padrão é a nuvem do Langfuse.
        publicKey: env.LANGFUSE_PUBLIC_KEY,
        secretKey: env.LANGFUSE_SECRET_KEY,
        baseUrl: env.LANGFUSE_BASE_URL,
        shouldExportSpan: ({ otelSpan }) =>
          isDefaultExportSpan(otelSpan) || otelSpan.instrumentationScope.name === SCOPE,
      }),
    ],
  });
  sdk.start();
  const instrumentation = new openinference.ClaudeAgentSDKInstrumentation({
    tracerProvider: trace.getTracerProvider(),
  });
  const traced = instrumentation.manuallyInstrument({ ...agentSdk });
  return { query: traced.query, stop: () => warnOnFailure(() => sdk.shutdown()) };
}
