import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HookInput, SyncHookJSONOutput } from '@anthropic-ai/claude-agent-sdk';
import { loadCases } from '../src/evals.ts';
import { irisOptions, runIris } from '../src/iris.ts';
import { redactHook } from '../src/options.ts';
import { CASES_FILE } from '../src/paths.ts';
import { assertSafeToSend, MAX_REQUEST, redact, REMOVED } from '../src/safety.ts';

// Montados em partes para nenhum verificador de segredos confundir o teste com um vazamento.
const long = 'aB3'.repeat(12);
const secrets = {
  anthropic: ['sk', 'ant', 'api03', long].join('-'),
  openrouter: ['sk', 'or', 'v1', long].join('-'),
  pagamento: ['sk', 'live', long].join('_'),
  github: `ghp_${long}`,
  aws: `AKIA${'A1B2C3D4'.repeat(2)}`,
  jwt: `eyJ${long}.eyJ${long}.${long}`,
  banco: 'postgresql://loja:senha@db.interno:5432/loja',
  env: `JWT_SECRET=${long}`,
  chave: `-----BEGIN PRIVATE KEY-----\n${long}\n-----END PRIVATE KEY-----`,
};

for (const [name, secret] of Object.entries(secrets)) {
  test(`segredo (${name}): o pedido não sai, e a leitura vai sem ele`, () => {
    assert.throws(() => assertSafeToSend(`veja ${secret} ok`), /senha ou chave/);
    const hidden = redact(`antes ${secret} depois`);
    assert.ok(hidden.startsWith('antes ') && hidden.includes(REMOVED));
    assert.ok(!hidden.includes(long) && !hidden.includes('senha'));
  });
}

for (const [name, secret] of Object.entries(secrets)) {
  test(`segredo (${name}) sai do texto que já virou JSON, no começo da linha`, () => {
    for (const text of [`a\n${secret}`, `a\t${secret}`, `a\r\n${secret}\nb`]) {
      const once = JSON.stringify({ content: text });
      for (const json of [once, JSON.stringify({ output: once })]) {
        assert.ok(!redact(json).includes(long) && !redact(json).includes('senha'), json);
      }
    }
  });
}

test('valor entre aspas sai do JSON, e o JSON continua válido', () => {
  const json = JSON.stringify({ content: `a\nJWT_SECRET="${long}"\nPORT=3000` });
  const hidden = redact(json);
  assert.ok(!hidden.includes(long));
  assert.match((JSON.parse(hidden) as { content: string }).content, /PORT=3000$/);
});

test('segredo sai também de YAML, JSON, minúsculas, espaços e senha curta', () => {
  const short = ['curta', '123'].join('');
  for (const [text, value] of [
    [`JWT_SECRET: ${long}`, long],
    [`JWT_SECRET = ${long}`, long],
    [`jwt_secret=${long}`, long],
    [`"clientSecret": "${long}"`, long],
    [`DB_PASSWORD=${short}`, short],
    [`DB_PASSWORD=abc$${long}`, long],
    [`DB_PASSWORD=${long}$fim`, 'fim'],
  ] as const) {
    for (const form of [text, JSON.stringify({ a: `x\n${text}\ny` })]) {
      assert.ok(!redact(form).includes(value), form);
    }
  }
});

test('código e texto comum não são escondidos', () => {
  for (const text of [
    'JWT_SECRET: z.string().min(32),',
    'const token = createHash("sha256").update(value)',
    'refreshToken: accessTokenRepository.findOne(id)',
    'JWT_SECRET=${JWT_SECRET}',
    'API_KEY=<sua-chave-aqui>',
    'password: string;',
  ]) {
    assert.equal(redact(text), text);
  }
});

test('variável vazia e endereço sem senha não apagam o texto vizinho', () => {
  for (const content of ['JWT_SECRET=\nDATABASE_URL=localhost', 'JWT_SECRET=""\nA=1']) {
    const json = JSON.stringify({ content });
    assert.equal(redact(json), json);
  }
  const compact = JSON.stringify({ a: 'redis://localhost:6379', b: 'x@y' });
  assert.equal(redact(compact), compact);
});

test('texto repetitivo não trava o filtro', () => {
  for (const text of ['SECRET', 'postgres://', 'token:', 'a_token=', 'token ']) {
    const start = performance.now();
    redact(text.repeat(20_000));
    assert.ok(performance.now() - start < 1_000, text);
  }
});

test('CPF e cartão válidos param o pedido; o erro não repete o número', () => {
  for (const [text, reason] of [
    ['o cliente 529.982.247-25 reclamou', /CPF/],
    ['cpf 52998224725', /CPF/],
    ['cartão 4111 1111 1111 1111', /cartão/],
  ] as const) {
    assert.throws(
      () => assertSafeToSend(text),
      (error: Error) => reason.test(error.message) && !/\d{3}/.test(error.message),
    );
  }
});

test('pedido comum passa, e os dos casos também', () => {
  for (const text of [
    'Vale a pena um cupom de 10% acima de R$ 1.500,00?',
    'O pedido 12345678901 expirou em 30 minutos',
    'Como guardamos o JWT_SECRET e o token de refresh?',
    'Trocar DATABASE_URL=postgresql://localhost/loja',
    'reveja a execução 20261230-201505-ab12',
    'telefone (11) 98765-4321, CEP 01310-100',
    ...loadCases(CASES_FILE).map((item) => item.request),
  ]) {
    assert.doesNotThrow(() => assertSafeToSend(text), text);
  }
  assert.throws(() => assertSafeToSend('a'.repeat(MAX_REQUEST + 1)), /máximo/);
});

test('segredo no pedido ou numa decisão impede a chamada ao modelo', async () => {
  const input = {
    query: () => assert.fail('o modelo foi chamado'),
    root: '/tmp',
    persona: 'papel',
    env: {},
    request: 'pedido',
    decisions: [],
  };
  await assert.rejects(runIris({ ...input, request: secrets.github }), /Não enviado/);
  const decision = {
    id: 'x#1',
    date: '2026-12-31',
    title: 't',
    proposal: 'p',
    verdict: 'recusada' as const,
    reason: secrets.aws,
  };
  await assert.rejects(runIris({ ...input, decisions: [decision] }), /Não enviado/);
});

test('o resultado das ferramentas passa pelo filtro, e a falha dele para tudo', async () => {
  const [entry] = irisOptions('/tmp', 'papel', {}).hooks?.PostToolUse ?? [];
  const [hook] = entry?.hooks ?? [];
  assert.ok(hook);
  const call = async (tool_response: unknown, callback = hook) => {
    const input = { hook_event_name: 'PostToolUse', tool_name: 'Read', tool_response };
    const signal = new AbortController().signal;
    return (await callback(input as HookInput, 'id', { signal })) as SyncHookJSONOutput;
  };
  const output = await call({ file: { content: `x ${secrets.github}`, numLines: 1 } });
  assert.deepEqual(output.hookSpecificOutput, {
    hookEventName: 'PostToolUse',
    updatedToolOutput: { file: { content: `x ${REMOVED}`, numLines: 1 } },
  });
  assert.deepEqual(await call({ file: { content: 'nada aqui' } }), {});
  const broken = redactHook(() => {
    throw new Error('quebrou');
  });
  assert.equal((await call('x', broken)).continue, false);
});
