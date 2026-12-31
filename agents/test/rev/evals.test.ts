import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO_ROOT } from '../../src/core/paths.ts';
import { applyEdit } from '../../src/evals/repo-copy.ts';
import {
  editedLine,
  loadRevCases,
  passed,
  revVersion,
  reviewCase,
  scoreboard,
  scoreReview,
  summarize,
} from '../../src/rev/evals.ts';
import { CASES_FILE } from '../../src/rev/paths.ts';
import { listRuns, saveRun } from '../../src/rev/runs.ts';

const revCases = loadRevCases(CASES_FILE);

test('os defeitos do Rev ainda cabem no código: 10 plantados e 3 limpos', () => {
  assert.equal(revCases.filter((item) => item.defect).length, 10);
  assert.equal(revCases.filter((item) => !item.defect).length, 3);
  for (const { id, edit } of revCases) {
    const content = readFileSync(join(REPO_ROOT, edit.file), 'utf8');
    assert.notEqual(applyEdit(content, edit), content, id);
  }
  assert.throws(() => applyEdit('a a', { file: 'f', find: 'a', replace: 'b' }), /2 vezes/);
});

const point = (overrides: object = {}) => ({
  priority: 'P1' as const,
  file: 'src/a.ts',
  line: 10,
  title: 't',
  scenario: 's',
  ...overrides,
});
const edit = { file: 'src/a.ts', find: 'x', replace: 'y' };

test('achado é P1 ou P2 perto da mudança; o resto é alarme falso', () => {
  const planted = { id: 'c', intent: 'i', edit, defect: 'd' };
  const score = (points: ReturnType<typeof point>[], revCase = planted) => {
    const { found, falseAlarms } = scoreReview(revCase, 12, { points });
    return [found, falseAlarms];
  };
  assert.deepEqual(score([point()]), [true, 0]);
  assert.deepEqual(score([point({ line: 60 })]), [false, 1]);
  assert.deepEqual(score([point({ file: 'src/b.ts' })]), [false, 1]);
  assert.deepEqual(score([point({ priority: 'P3' })]), [false, 0]);
  assert.deepEqual(scoreReview({ id: 'c', intent: 'i', edit }, 12, { points: [point()] }), {
    found: null,
    falseAlarms: 1,
  });
  assert.equal(editedLine('a\nb\nx', edit), 3);
});

test('o resumo do Rev traz cobertura, precisão e mudanças limpas', () => {
  const text = summarize([
    { found: true, falseAlarms: 0 },
    { found: false, falseAlarms: 1 },
    { found: null, falseAlarms: 0 },
  ]);
  assert.match(text, /1\/2 defeitos/);
  assert.match(text, /Precisão: 50%/);
  assert.match(text, /limpas sem alarme: 1\/1/);
  assert.match(summarize([]), /Precisão: sem dados/);
});

test('o Rev avaliado recebe o diff sem o gabarito e só com leitura', async () => {
  const revCase = revCases[0];
  assert.ok(revCase?.defect);
  let seen = '';
  const result = await reviewCase({
    // eslint-disable-next-line @typescript-eslint/require-await
    query: async function* ({ prompt, options }) {
      seen = prompt;
      assert.deepEqual(options.tools, ['Read', 'Glob', 'Grep']);
      assert.notEqual(options.cwd, REPO_ROOT);
      assert.equal(options.model, 'modelo-do-rev');
      const structured_output = { points: [] };
      yield {
        type: 'result',
        subtype: 'success',
        is_error: false,
        structured_output,
        total_cost_usd: 0.2,
      } as never;
    },
    root: REPO_ROOT,
    persona: 'papel',
    env: { REV_MODEL: 'modelo-do-rev' },
    revCase,
  });
  assert.equal(result.found, false);
  assert.equal(result.costUsd, 0.2);
  assert.match(seen, /^-.*FOR UPDATE/m);
  assert.ok(!seen.includes(revCase.defect) && !seen.includes(REPO_ROOT));
});

test('passar é achar o defeito sem alarme falso; o placar conta por caso', () => {
  assert.ok(passed({ found: true, falseAlarms: 0 }) && passed({ found: null, falseAlarms: 0 }));
  assert.ok(!passed({ found: false, falseAlarms: 0 }) && !passed({ found: true, falseAlarms: 1 }));
  const cases = ['a', 'b'].map((id) => ({ id, intent: 'i', edit }));
  const runs = [
    { case: 'a', found: true, falseAlarms: 0 },
    { case: 'a', found: false, falseAlarms: 0 },
  ];
  assert.match(scoreboard(cases, runs).join(), /a +1\/2 passaram,b +não rodou/);
});

test('a execução do Rev fica guardada com o modelo e a versão do papel', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'rev-')), 'rev');
  const saved = {
    id: '20261231-101500-ab12',
    case: 'c',
    model: 'm',
    version: revVersion('papel'),
    costUsd: 0.1,
    found: null,
    falseAlarms: 0,
    review: { points: [] },
  };
  saveRun(dir, saved);
  assert.deepEqual(listRuns(dir), [saved]);
  assert.notEqual(revVersion('papel'), revVersion('outro'));
});
