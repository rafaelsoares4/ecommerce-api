import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isQuotaError, parseEvaluate, planCases, runCases } from '../../src/evals/cases.ts';

test('avaliar repete o padrão, ou quantas vezes forem pedidas', () => {
  assert.deepEqual(parseEvaluate(['a', 'b'], 3), { names: ['a', 'b'], times: 3 });
  assert.deepEqual(parseEvaluate(['a', '--vezes', '1', 'b'], 3), { names: ['a', 'b'], times: 1 });
  for (const bad of ['0', '11', 'x', '1.5'])
    assert.throws(() => parseEvaluate(['--vezes', bad], 3));
  assert.throws(() => parseEvaluate(['a', '--vezes'], 3));
});

test('o fim da cota é reconhecido; outro erro, não', () => {
  assert.ok(isQuotaError('API Error: Request rejected (429) · free-models-per-day'));
  assert.ok(!isQuotaError('O agente não devolveu o relatório'));
});

const cases = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

test('pendentes desconta o que já rodou; os outros rodam tudo', () => {
  const plan = (names: string[]) =>
    planCases({ names, times: 2, cases, alreadyRun: ({ id }) => ({ a: 2, b: 1 })[id] ?? 0 }).map(
      ([item, times]) => `${item.id}${times}`,
    );
  assert.deepEqual(plan(['pendentes']), ['b1', 'c2']);
  assert.deepEqual(plan(['todos']), ['a2', 'b2', 'c2']);
  assert.deepEqual(plan(['c']), ['c2']);
  assert.throws(() => plan(['x']), /Caso não encontrado: x/);
});

test('erro conta como falha e segue; o fim da cota para tudo sem contar', async () => {
  const seen: string[] = [];
  const attempt = (errors: Record<string, string>) => (item: { id: string }) => {
    seen.push(item.id);
    const error = errors[item.id];
    return error ? Promise.reject(new Error(error)) : Promise.resolve(true);
  };
  const plan = cases.map((item): [{ id: string }, number] => [item, 1]);
  const broken = await runCases(plan, attempt({ a: 'quebrou' }));
  assert.ok(broken.failed);
  assert.match(broken.summary.join(), /a +0\/1 passaram,b +1\/1 passaram,c +1\/1/);
  seen.length = 0;
  const quota = await runCases(plan, attempt({ b: 'HTTP 429' }));
  assert.deepEqual(seen, ['a', 'b']);
  assert.match(quota.summary.join(), /b +0\/0 passaram,A cota do provedor acabou/);
  assert.deepEqual(await runCases([], attempt({})), { summary: ['Nada pendente.'], failed: false });
});
