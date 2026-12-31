import type { Options } from '@anthropic-ai/claude-agent-sdk';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO_ROOT } from '../../src/core/paths.ts';
import { readPersona } from '../../src/core/runner.ts';
import { buildPrompt, irisOptions, irisVersion, runIris, SKILLS } from '../../src/iris/agent.ts';
import { PERSONA_FILE } from '../../src/iris/paths.ts';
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
    version: 'v1',
    env: {},
    request: 'o que falta?',
    decisions: [],
  });
}

test('devolve o relatório validado, com custo e turnos', async () => {
  const done = await run(success);
  assert.equal(done.report.ideas[0]?.title, 'Aviso de envio');
  assert.equal(done.costUsd, 0.5);
  assert.equal(done.version, 'v1');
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

test('o prompt leva as decisões e o pedido; o papel vai sem o frontmatter', () => {
  const decision = {
    id: 'x#1',
    date: '2026-12-30',
    title: 'Pontos',
    proposal: 'Programa de pontos.',
    verdict: 'rejected' as const,
    reason: 'Cedo demais.',
  };
  assert.match(buildPrompt('e agora?', [decision]), /\[rejected, 2026-12-30\] Pontos.*Cedo demais/);
  assert.match(buildPrompt('e agora?', []), /Nenhuma decisão/);
  assert.match(readPersona(PERSONA_FILE), /^Você é a \*\*Iris\*\*/);
  assert.ok(REPO_ROOT.length > 1);
});

test('segredo no pedido ou numa decisão impede a chamada ao modelo', async () => {
  const input = {
    query: () => assert.fail('o modelo foi chamado'),
    root: '/tmp',
    persona: 'papel',
    version: 'v1',
    env: {},
    request: 'pedido',
    decisions: [],
  };
  await assert.rejects(runIris({ ...input, request: `ghp_${'aB3'.repeat(12)}` }), /Não enviado/);
  const decision = {
    id: 'x#1',
    date: '2026-12-31',
    title: 't',
    proposal: 'p',
    verdict: 'rejected' as const,
    reason: `AKIA${'A1B2C3D4'.repeat(2)}`,
  };
  await assert.rejects(runIris({ ...input, decisions: [decision] }), /Não enviado/);
});

test('a versão muda com o papel, e só com ele', () => {
  assert.match(irisVersion('papel'), /^[0-9a-f]{8}$/);
  assert.equal(irisVersion('papel'), irisVersion('papel'));
  assert.notEqual(irisVersion('papel'), irisVersion('outro papel'));
});
