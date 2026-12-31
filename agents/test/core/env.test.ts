import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { childEnv, maxUsd, modelFor, withEnvFile } from '../../src/core/env.ts';

const root = mkdtempSync(join(tmpdir(), 'env-'));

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
    () => modelFor({ ...other, ANTHROPIC_AUTH_TOKEN: 'p' }, 'REV_MODEL', 'IRIS_MODEL'),
    /defina REV_MODEL ou IRIS_MODEL/,
  );
});

test('variável vazia vale como ausente', () => {
  assert.equal(modelFor({ IRIS_MODEL: '' }, 'IRIS_MODEL'), 'claude-opus-5-6');
  assert.equal(maxUsd({ IRIS_MAX_USD: '' }), 2);
});

test('o teto de gasto precisa ser um número positivo', () => {
  assert.equal(maxUsd({}), 2);
  assert.equal(maxUsd({ IRIS_MAX_USD: '0.5' }), 0.5);
  for (const value of ['0', '-1', 'abc']) assert.throws(() => maxUsd({ IRIS_MAX_USD: value }));
});

test('o modelo do Rev vence o da Iris, que serve de reserva', () => {
  const names = ['REV_MODEL', 'IRIS_MODEL'];
  assert.equal(modelFor({ REV_MODEL: 'r', IRIS_MODEL: 'i' }, ...names), 'r');
  assert.equal(modelFor({ REV_MODEL: '', IRIS_MODEL: 'i' }, ...names), 'i');
});
