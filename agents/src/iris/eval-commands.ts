import { localDay } from '../core/dates.ts';
import { REPO_ROOT } from '../core/paths.ts';
import { readPersona } from '../core/runner.ts';
import { clean } from '../core/text.ts';
import { findCase, parseEvaluate, planCases, runCases } from '../evals/cases.ts';
import { withRepoCopy } from '../evals/repo-copy.ts';
import { irisModel, irisVersion } from './agent.ts';
import { ask } from './ask.ts';
import {
  checkRun,
  GRADES,
  loadCases,
  loadGrades,
  recordGrade,
  runsOf,
  scoreboard,
  type EvalCase,
  type Grade,
  type Target,
} from './evals.ts';
import * as paths from './paths.ts';
import { renderRun } from './render.ts';
import { listRuns, loadRun } from './runs.ts';

/** Uma tentativa pode ser sorte. */
const DEFAULT_TIMES = 3;

const target = (): Target => ({
  model: irisModel(process.env),
  version: irisVersion(readPersona(paths.PERSONA_FILE)),
});

export async function evaluate(args: string[]): Promise<void> {
  const cases = loadCases(paths.CASES_FILE);
  const { names, times } = parseEvaluate(args, DEFAULT_TIMES);
  if (names.length === 0) {
    console.log(cases.map((item) => `${item.id.padEnd(28)} ${item.request}`).join('\n'));
    return;
  }
  const runs = listRuns(paths.RUNS_DIR);
  const current = target();
  const alreadyRun = (item: EvalCase) => runsOf(item, runs, current).length;
  const plan = planCases({ names, times, cases, alreadyRun });
  const { summary, failed } = await runCases(plan, attempt);
  console.log(`\n${summary.join('\n')}`);
  if (failed) process.exitCode = 1;
}

async function attempt(item: EvalCase): Promise<boolean> {
  const { request, decisions } = item;
  const run = item.edits.length
    ? await withRepoCopy(REPO_ROOT, item.edits, (root) => ask({ request, decisions, root }))
    : await ask({ request, decisions });
  const failures = checkRun(item, run);
  console.log(
    [
      `\n# ${item.id}: ${failures.length ? 'FALHOU' : 'passou nas checagens'}`,
      ...failures.map((failure) => `  - ${clean(failure)}`),
      `Critério para a sua nota: ${item.good}\n`,
      renderRun(run, { forEval: true }),
      `Para dar a nota: npm run iris -- nota ${item.id} ${run.id} passa|nao-passa "motivo"`,
    ].join('\n'),
  );
  return failures.length === 0;
}

export function board(): void {
  const current = target();
  const lines = scoreboard(
    loadCases(paths.CASES_FILE),
    listRuns(paths.RUNS_DIR),
    loadGrades(paths.GRADES_FILE),
    current,
  );
  const title = `Modelo: ${clean(current.model)} · versão do papel: ${current.version}`;
  console.log([title, '', ...lines].join('\n'));
}

const isGrade = (value: string): value is Grade['grade'] =>
  (GRADES as readonly string[]).includes(value);

export function grade([name = '', runId = '', value = '', ...words]: string[]): void {
  const evalCase = findCase(loadCases(paths.CASES_FILE), name);
  if (loadRun(paths.RUNS_DIR, runId).request !== evalCase.request) {
    throw new Error(`A execução ${runId} não é do caso ${name}`);
  }
  if (!isGrade(value)) throw new Error('A nota é passa ou nao-passa');
  const note = words.join(' ').trim();
  if (!note) throw new Error('Diga o motivo da nota');
  recordGrade(paths.GRADES_FILE, {
    case: name,
    run: runId,
    date: localDay(new Date()),
    grade: value,
    note,
  });
  console.log('Nota registrada em agents/evals/iris/grades.json');
}
