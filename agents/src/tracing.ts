import * as agentSdk from '@anthropic-ai/claude-agent-sdk';

type Query = typeof agentSdk.query;
const KEYS = ['LANGFUSE_PUBLIC_KEY', 'LANGFUSE_SECRET_KEY', 'LANGFUSE_BASE_URL'] as const;
const SCOPE = '@arizeai/openinference-instrumentation-claude-agent-sdk';

export const tracingEnabled = (env: NodeJS.ProcessEnv) => KEYS.every((key) => Boolean(env[key]));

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
 * Com as três variáveis do Langfuse, cada passo da Iris vira um trace. Sem elas, nada é carregado
 * nem enviado.
 */
export async function startTracing(
  env: NodeJS.ProcessEnv,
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
    serviceName: 'iris',
    spanProcessors: [
      new LangfuseSpanProcessor({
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
