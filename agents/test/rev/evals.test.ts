import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO_ROOT } from '../../src/core/paths.ts';
import { applyEdit } from '../../src/evals/repo-copy.ts';
import {
  loadRevCases,
  passed,
  revVersion,
  reviewCase,
  scoreboard,
  scoreReview,
  spotsOf,
  summarize,
} from '../../src/rev/evals.ts';
import { CASES_FILE } from '../../src/rev/paths.ts';
import { listRuns, saveRun } from '../../src/rev/runs.ts';

const revCases = loadRevCases(CASES_FILE);

const read = (file: string) => readFileSync(join(REPO_ROOT, file), 'utf8');

test('os casos do Rev ainda cabem no código: 15 defeitos e 4 mudanças limpas', () => {
  assert.equal(revCases.filter((item) => item.defect).length, 15);
  assert.equal(revCases.filter((item) => !item.defect).length, 4);
  for (const { id, edits, alsoAt } of revCases) {
    const changed = new Map<string, string>();
    for (const edit of edits) {
      const before = changed.get(edit.file) ?? read(edit.file);
      changed.set(edit.file, applyEdit(before, edit));
      assert.notEqual(changed.get(edit.file), before, id);
    }
    for (const { file, find } of alsoAt) assert.equal(read(file).split(find).length, 2, id);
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

test('o ponto conta perto do que mudou ou de onde o defeito aparece', () => {
  const files: Record<string, string> = { 'src/a.ts': 'a\nb\nx', 'src/b.ts': 'c\nd' };
  const spots = spotsOf(
    {
      edits: [{ file: 'src/a.ts', find: 'x', replace: 'y\nz' }],
      alsoAt: [{ file: 'src/b.ts', find: 'd' }],
    },
    (file) => files[file] ?? '',
  );
  assert.deepEqual(spots, [
    { file: 'src/a.ts', from: -9, to: 16 },
    { file: 'src/b.ts', from: -10, to: 14 },
  ]);
  const missing = { edits: [], alsoAt: [{ file: 'src/b.ts', find: 'nada' }] };
  assert.throws(() => spotsOf(missing, () => 'c'), /não existe/);
});

test('fora do caso é ponto a conferir; alarme falso é só em mudança limpa', () => {
  const spots = [
    { file: 'src/a.ts', from: 1, to: 20 },
    { file: 'src/b.ts', from: 40, to: 50 },
  ];
  const score = (hasDefect: boolean, ...points: ReturnType<typeof point>[]) => {
    const { found, falseAlarms, toCheck } = scoreReview(hasDefect, spots, { points });
    return [found, falseAlarms, toCheck];
  };
  assert.deepEqual(score(true, point()), [true, 0, 0]);
  assert.deepEqual(score(true, point({ file: 'src/b.ts', line: 45 })), [true, 0, 0]);
  assert.deepEqual(score(true, point({ line: 21 })), [false, 0, 1]);
  assert.deepEqual(score(true, point({ file: 'src/b.ts' })), [false, 0, 1]);
  assert.deepEqual(score(true, point(), point({ line: 60 })), [true, 0, 1]);
  assert.deepEqual(score(true, point({ priority: 'P3' })), [false, 0, 0]);
  assert.deepEqual(score(false, point(), point({ line: 60 })), [null, 1, 1]);
});

test('o resumo do Rev traz cobertura, mudanças limpas e o que falta conferir', () => {
  const text = summarize([
    { found: true, falseAlarms: 0, toCheck: 2 },
    { found: false, falseAlarms: 0, toCheck: 0 },
    { found: null, falseAlarms: 1, toCheck: 1 },
    { found: null, falseAlarms: 0, toCheck: 0 },
  ]);
  assert.match(text, /1\/2 defeitos/);
  assert.match(text, /sem alarme falso: 1\/2/);
  assert.match(text, /a conferir: 3/);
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

/** Roda um caso com um Rev de mentira, que devolve estes pontos; traz também o pedido que ele leu. */
async function reviewWith(id: string, points: ReturnType<typeof point>[]) {
  const revCase = revCases.find((item) => item.id === id);
  assert.ok(revCase?.defect);
  let seen = '';
  const result = await reviewCase({
    // eslint-disable-next-line @typescript-eslint/require-await
    query: async function* ({ prompt }) {
      seen = prompt;
      yield {
        type: 'result',
        subtype: 'success',
        is_error: false,
        structured_output: { points },
        total_cost_usd: 0,
      } as never;
    },
    root: REPO_ROOT,
    persona: 'papel',
    env: { REV_MODEL: 'm' },
    revCase,
  });
  return { ...result, seen, revCase };
}

test('o diff de um caso em dois arquivos traz os dois, sem dizer onde mais olhar', async () => {
  const { seen, revCase } = await reviewWith('permission-opens-admin', []);
  assert.match(seen, /^\+ {2}CUSTOMER: \['payments:read'\]/m);
  assert.match(seen, /^\+ {2}@RequirePermissions\('payments:read'\)/m);
  assert.ok(revCase.defect && !seen.includes(revCase.defect));
  assert.ok(revCase.alsoAt.length > 0);
  for (const { find } of revCase.alsoAt) assert.ok(!seen.includes(find));
});

test('citar o outro arquivo em que o defeito aparece é achar', async () => {
  const file = 'src/shared/cache/rate-limiter.ts';
  const line =
    read(file)
      .split('\n')
      .findIndex((text) => text.includes('return `ratelimit:')) + 1;
  const { found, toCheck } = await reviewWith('shared-counter', [point({ file, line })]);
  assert.deepEqual([found, toCheck], [true, 0]);
});

test('passar é achar o defeito e não acusar mudança limpa; o placar conta por caso', () => {
  const score = { falseAlarms: 0, toCheck: 0 };
  assert.ok(passed({ ...score, found: true, toCheck: 1 }) && passed({ ...score, found: null }));
  assert.ok(!passed({ ...score, found: false }));
  assert.ok(!passed({ ...score, found: null, falseAlarms: 1 }));
  const edits = [{ file: 'src/a.ts', find: 'x', replace: 'y' }];
  const cases = ['a', 'b'].map((id) => ({ id, intent: 'i', edits, alsoAt: [] }));
  const runs = [
    { ...score, case: 'a', found: true },
    { ...score, case: 'a', found: false },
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
  saveRun(dir, { ...saved, toCheck: 2 });
  assert.deepEqual(listRuns(dir), [{ ...saved, toCheck: 2 }]);
  // Gravadas antes de o placar separar os pontos a conferir.
  const old = (found: boolean | null) => {
    writeFileSync(
      join(dir, `${saved.id}.json`),
      JSON.stringify({ ...saved, found, falseAlarms: 1 }),
    );
    return listRuns(dir).map((run) => [run.falseAlarms, run.toCheck]);
  };
  assert.deepEqual(old(true), [[0, 1]]);
  assert.deepEqual(old(null), [[1, 0]]);
  assert.notEqual(revVersion('papel'), revVersion('outro'));
});
