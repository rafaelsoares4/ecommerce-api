import type { Options } from '@anthropic-ai/claude-agent-sdk';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { childEnv, maxUsd, withEnvFile } from '../src/env.ts';
import { SKILLS } from '../src/guard.ts';
import { buildPrompt, irisOptions, readPersona, runIris } from '../src/iris.ts';
import { PERSONA_FILE, REPO_ROOT } from '../src/paths.ts';
import { tracingEnabled, warnOnFailure } from '../src/tracing.ts';
import { report } from './fixtures.ts';

const root = mkdtempSync(join(tmpdir(), 'iris-'));
writeFileSync(join(root, 'a.md'), 'um\ndois\n');

const success = {
  type: 'result',
  subtype: 'success',
  is_error: false,
  result: '',
  total_cost_usd: 0.5,
  num_turns: 4,
  permission_denials: [],
  structured_output: report(),
};

function run(result: object, seen?: (params: { prompt: string; options: Options }) => void) {
  return runIris({
    // eslint-disable-next-line @typescript-eslint/require-await
    query: async function* (params) {
      seen?.(params);
      yield { type: 'system' };
      yield result as { type: string };
    },
    root,
    persona: 'papel',
    env: {},
    request: 'o que falta?',
    decisions: [],
  });
}

test('devolve o relatório validado, com custo e turnos', async () => {
  const done = await run(success);
  assert.equal(done.report.ideas[0]?.title, 'Aviso de envio');
  assert.equal(done.costUsd, 0.5);
  assert.deepEqual(done.brokenEvidence, []);
});

test('aponta evidência que não existe', async () => {
  const bad = report({ evidence: [{ file: 'a.md', line: 3, shows: 'x' }] });
  const done = await run({ ...success, structured_output: bad });
  assert.match(done.brokenEvidence[0] ?? '', /a\.md:3 \(o arquivo tem só 2 linhas\)/);
});

test('erro do SDK, resposta sem relatório e relatório fora do formato falham', async () => {
  const limit = { type: 'result', subtype: 'error_max_budget_usd', errors: ['limite'] };
  await assert.rejects(run(limit), /error_max_budget_usd/);
  await assert.rejects(run({ ...success, structured_output: undefined }), /não devolveu/);
  await assert.rejects(run({ ...success, is_error: true }), /não devolveu/);
  await assert.rejects(run({ ...success, structured_output: { answer: 'x' } }));
});

test('o agente só recebe leitura, e o hook nega o resto', async () => {
  const options = irisOptions(root, 'papel', {});
  assert.deepEqual(options.tools, ['Read', 'Glob', 'Grep', 'Skill']);
  assert.equal(options.permissionMode, 'dontAsk');
  assert.deepEqual(options.settingSources, ['project']);
  assert.deepEqual(options.settings, {
    permissions: { blockReadsOutsideWorkingDirectories: true },
    // Sem isto, o ~/.claude/CLAUDE.md de quem roda vai para o provedor do modelo.
    claudeMdExcludes: ['**/CLAUDE.md', '**/CLAUDE.local.md', '**/.claude/rules/**'],
  });
  assert.equal(options.strictMcpConfig, true);
  assert.deepEqual(options.skills, SKILLS);
  // Numa busca pela raiz, só estas regras tiram os arquivos bloqueados do resultado.
  assert.deepEqual(options.disallowedTools, [
    'Read(.env)',
    'Read(.env.*)',
    'Read(.git/**)',
    'Read(agents/evals/**)',
    'Read(agents/.runs/**)',
    'Read(agents/test/**)',
  ]);
  assert.equal(options.hooks?.PreToolUse?.[0]?.onFailure, 'block');
  const hook = options.hooks?.PreToolUse?.[0]?.hooks[0];
  assert.ok(hook);
  const call = (tool_name: string, tool_input: unknown) =>
    hook(
      { hook_event_name: 'PreToolUse', tool_name, tool_input } as Parameters<typeof hook>[0],
      undefined,
      { signal: new AbortController().signal },
    );
  assert.deepEqual(await call('Read', { file_path: 'a.md' }), {});
  assert.match(JSON.stringify(await call('Bash', { command: 'ls' })), /"deny"/);
});

test('segredos da API e do Langfuse não chegam ao processo do agente', () => {
  const env = childEnv({
    PATH: '/bin',
    ANTHROPIC_API_KEY: 'k',
    JWT_SECRET: 's',
    DATABASE_URL: 'd',
    LANGFUSE_SECRET_KEY: 'l',
  });
  assert.equal(env.PATH, '/bin');
  assert.equal(env.ANTHROPIC_API_KEY, 'k');
  assert.equal(env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC, '1');
  for (const key of ['JWT_SECRET', 'DATABASE_URL', 'LANGFUSE_SECRET_KEY']) {
    assert.equal(env[key], undefined);
  }
});

test('o agents/.env vence o ambiente', () => {
  const file = join(root, 'exemplo.txt');
  writeFileSync(file, 'ANTHROPIC_BASE_URL=https://openrouter.ai/api\n');
  const env = { ANTHROPIC_BASE_URL: 'https://api.anthropic.com', PATH: '/bin' };
  assert.deepEqual(withEnvFile(env, file), {
    ANTHROPIC_BASE_URL: 'https://openrouter.ai/api',
    PATH: '/bin',
  });
  assert.deepEqual(withEnvFile(env, join(root, 'nada')), env);
});

test('com outro servidor, nenhuma credencial da Anthropic sai', () => {
  const other = { ANTHROPIC_BASE_URL: 'https://openrouter.ai/api' };
  assert.throws(() => childEnv(other), /defina ANTHROPIC_AUTH_TOKEN/);
  assert.throws(() => childEnv({ ...other, ANTHROPIC_AUTH_TOKEN: ' ' }), /ANTHROPIC_AUTH_TOKEN/);
  const env = childEnv({
    ...other,
    ANTHROPIC_AUTH_TOKEN: 'provedor',
    ANTHROPIC_API_KEY: 'segredo',
    ANTHROPIC_CUSTOM_HEADERS: 'x: segredo',
    CLAUDE_CODE_OAUTH_TOKEN: 'segredo',
  });
  assert.equal(env.ANTHROPIC_AUTH_TOKEN, 'provedor');
  assert.ok(!Object.values(env).join().includes('segredo'));
  assert.throws(
    () => irisOptions(root, 'papel', { ...other, ANTHROPIC_AUTH_TOKEN: 'p' }),
    /defina IRIS_MODEL/,
  );
});

test('o Langfuse só liga com as três variáveis', () => {
  const keys = { LANGFUSE_PUBLIC_KEY: 'a', LANGFUSE_SECRET_KEY: 'b' };
  assert.equal(tracingEnabled({}), false);
  assert.equal(tracingEnabled(keys), false);
  assert.equal(tracingEnabled({ ...keys, LANGFUSE_BASE_URL: 'https://x' }), true);
});

test('falha ao enviar o trace vira aviso, sem derrubar a resposta', async () => {
  const warnings: string[] = [];
  await warnOnFailure(
    () => Promise.reject(new Error('Unauthorized')),
    (text) => warnings.push(text),
  );
  assert.match(warnings.join(), /não foi enviado.*Unauthorized/);
});

test('variável vazia vale como ausente', () => {
  assert.equal(irisOptions(root, 'papel', { IRIS_MODEL: '' }).model, 'claude-opus-5-6');
  assert.equal(maxUsd({ IRIS_MAX_USD: '' }), 2);
});

test('o teto de gasto precisa ser um número positivo', () => {
  assert.equal(maxUsd({}), 2);
  assert.equal(maxUsd({ IRIS_MAX_USD: '0.5' }), 0.5);
  for (const value of ['0', '-1', 'abc']) assert.throws(() => maxUsd({ IRIS_MAX_USD: value }));
});

test('o prompt leva as decisões e o pedido; o papel vai sem o frontmatter', () => {
  const decision = {
    id: 'x#1',
    date: '2026-12-30',
    title: 'Pontos',
    proposal: 'Programa de pontos.',
    verdict: 'recusada' as const,
    reason: 'Cedo demais.',
  };
  assert.match(buildPrompt('e agora?', [decision]), /\[recusada, 2026-12-30\] Pontos.*Cedo demais/);
  assert.match(buildPrompt('e agora?', []), /Nenhuma decisão/);
  assert.match(readPersona(PERSONA_FILE), /^Você é a \*\*Iris\*\*/);
  assert.ok(REPO_ROOT.length > 1);
});
