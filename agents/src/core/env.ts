import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const DEFAULT_MODEL = 'claude-opus-5-6';
const DEFAULT_MAX_USD = 2;

/** As únicas variáveis que chegam ao processo do Claude Code. */
const PASSED_ON =
  /^(PATH|HOME|USER|LOGNAME|SHELL|LANG|LC_.*|TERM|TMPDIR|ANTHROPIC_.*|CLAUDE_CONFIG_DIR|CLAUDE_CODE_OAUTH_TOKEN|HTTPS?_PROXY|NO_PROXY|NODE_EXTRA_CA_CERTS)$/;
const ANTHROPIC_KEY = /^(ANTHROPIC_|CLAUDE_CODE_OAUTH_TOKEN$)/;
const PROVIDER_KEYS = ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN'];

/**
 * O ambiente com o `agents/.env` por cima. O arquivo vence: o app do Claude já define
 * ANTHROPIC_BASE_URL no terminal dele, e a chave de outro provedor iria para a Anthropic.
 */
export function withEnvFile(env: NodeJS.ProcessEnv, file: string): NodeJS.ProcessEnv {
  if (!existsSync(file)) return env;
  return { ...env, ...parseEnv(readFileSync(file, 'utf8')) };
}

/** Outro servidor de modelo, que nunca pode receber credencial da Anthropic. */
function isOtherServer(baseUrl: string | undefined): boolean {
  return Boolean(baseUrl) && new URL(baseUrl ?? '').hostname !== 'api.anthropic.com';
}

/** Só o que o Claude Code precisa: segredos da API e do Langfuse não chegam ao processo dele. */
export function childEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const picked = Object.entries(env).filter(
    (entry): entry is [string, string] => entry[1] !== undefined && PASSED_ON.test(entry[0]),
  );
  let kept = picked;
  if (isOtherServer(env.ANTHROPIC_BASE_URL)) {
    // Sem token próprio, o SDK mandaria o login do Claude desta máquina para o outro servidor.
    if (!env.ANTHROPIC_AUTH_TOKEN?.trim()) {
      throw new Error(
        'Com ANTHROPIC_BASE_URL, defina ANTHROPIC_AUTH_TOKEN com a chave do provedor',
      );
    }
    kept = picked.filter(([key]) => PROVIDER_KEYS.includes(key) || !ANTHROPIC_KEY.test(key));
  }
  return {
    ...Object.fromEntries(kept),
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
    ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
    // Sem telemetria nem busca de atualização: com outro servidor de modelo, nada vai à Anthropic.
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  };
}

/** O modelo da primeira variável preenchida, ou o padrão. */
export function modelFor(env: NodeJS.ProcessEnv, ...names: string[]): string {
  const model = names.map((name) => env[name]).find(Boolean);
  if (!model && isOtherServer(env.ANTHROPIC_BASE_URL)) {
    throw new Error(
      `Com ANTHROPIC_BASE_URL, defina ${names.join(' ou ')} com um modelo do provedor`,
    );
  }
  return model ?? DEFAULT_MODEL;
}

export function maxUsd(env: NodeJS.ProcessEnv): number {
  const value = Number(env.IRIS_MAX_USD || DEFAULT_MAX_USD);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error('IRIS_MAX_USD deve ser maior que zero');
  }
  return value;
}
