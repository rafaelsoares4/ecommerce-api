import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { test } from 'node:test';
import {
  checkLangfuse,
  maskProcessor,
  tracingEnabled,
  warnOnFailure,
} from '../../src/core/tracing.ts';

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

test('conferir o Langfuse manda só as chaves, para o endereço certo', async () => {
  const keys = { LANGFUSE_PUBLIC_KEY: 'pk', LANGFUSE_SECRET_KEY: 'sk' };
  assert.match(await checkLangfuse(keys), /falta LANGFUSE_BASE_URL/);
  const env = { ...keys, LANGFUSE_BASE_URL: 'https://cloud.langfuse.com' };
  const fake = (status: number) => (url: unknown, init?: RequestInit) => {
    assert.equal(String(url), 'https://cloud.langfuse.com/api/public/projects');
    assert.equal(init?.body, undefined);
    return Promise.resolve(new Response('{}', { status }));
  };
  assert.match(await checkLangfuse(env, fake(200)), /ligado em cloud\.langfuse\.com/);
  await assert.rejects(checkLangfuse(env, fake(401)), /recusou as chaves \(HTTP 401\)/);
  await assert.rejects(checkLangfuse({ ...env, LANGFUSE_BASE_URL: 'http://x.com' }), /https/);
});

test('o trace sai sem segredo e sem a pasta pessoal, em todos os campos', () => {
  const secret = `ghp_${'aB3'.repeat(12)}`;
  const text = `${homedir()}/x ${secret}`;
  const span = {
    attributes: { 'output.value': text, lista: [text], numero: 1 },
    events: [{ attributes: { erro: text } }, {}],
    status: { message: text },
  };
  maskProcessor.onEnd(span);
  const sent = JSON.stringify(span);
  assert.ok(!sent.includes(secret) && !sent.includes(homedir()));
  assert.equal(span.attributes['output.value'], '~/x [segredo removido]');
  assert.equal(span.attributes.numero, 1);
});
