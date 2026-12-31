import { ask } from './ask.ts';
import { localDay } from './dates.ts';
import { modelFor } from './env.ts';
import {
  checkRun,
  findCase,
  GRADES,
  loadCases,
  loadGrades,
  recordGrade,
  runsOf,
  scoreboard,
  type EvalCase,
  type Grade,
} from './evals.ts';
import * as paths from './paths.ts';
import { clean, errorText, renderRun } from './render.ts';
import { withRepoCopy } from './repo-copy.ts';
import { listRuns, loadRun } from './runs.ts';

/** Uma tentativa pode ser sorte. */
const DEFAULT_TIMES = 3;

/** A cota do provedor acabou: insistir só repetiria o erro em todos os casos. */
export const isQuotaError = (text: string) => /per-day|\b429\b|quota/i.test(text);

export function parseEvaluate(args: string[]): { names: string[]; times: number } {
  const at = args.indexOf('--vezes');
  if (at < 0) return { names: args, times: DEFAULT_TIMES };
  const times = Number(args[at + 1]);
  if (!Number.isInteger(times) || times < 1 || times > 10) throw new Error('--vezes vai de 1 a 10');
  return { names: args.toSpliced(at, 2), times };
}

/** Quantas vezes falta rodar cada caso. `pendentes` desconta o que este modelo já fez. */
function plan(names: string[], times: number, cases: EvalCase[]): [EvalCase, number][] {
  if (names[0] === 'pendentes') {
    const runs = listRuns(paths.RUNS_DIR);
    const model = modelFor(process.env);
    return cases
      .map((item): [EvalCase, number] => [item, times - runsOf(item, runs, model).length])
      .filter(([, missing]) => missing > 0);
  }
  const chosen = names[0] === 'todos' ? cases : names.map((name) => findCase(cases, name));
  return chosen.map((item) => [item, times]);
}

export async function evaluate(args: string[]): Promise<void> {
  const cases = loadCases(paths.CASES_FILE);
  const { names, times } = parseEvaluate(args);
  if (names.length === 0) {
    console.log(cases.map((item) => `${item.id.padEnd(28)} ${item.request}`).join('\n'));
    return;
  }
  const summary: string[] = [];
  let failed = false;
  // Um por vez: os provedores gratuitos limitam as chamadas por minuto.
  for (const [item, count] of plan(names, times, cases)) {
    const { passed, done, quota } = await repeat(item, count);
    failed ||= passed < count;
    summary.push(`${item.id.padEnd(28)} ${passed}/${done} passaram`);
    if (quota) {
      summary.push('A cota do provedor acabou. Continue depois com: avaliar pendentes');
      break;
    }
  }
  console.log(`\n${summary.join('\n') || 'Nada pendente.'}`);
  if (failed) process.exitCode = 1;
}

/** Roda um caso `count` vezes. Erro numa tentativa conta como falha; fim da cota, não. */
async function repeat(item: EvalCase, count: number) {
  let passed = 0;
  for (let done = 0; done < count; done += 1) {
    process.stderr.write(`${item.id} (${done + 1}/${count})\n`);
    try {
      if (await attempt(item)) passed += 1;
    } catch (error) {
      const text = errorText(error);
      console.log(`\n# ${item.id}: ERRO: ${text}`);
      if (isQuotaError(text)) return { passed, done, quota: true };
    }
  }
  return { passed, done: count, quota: false };
}

async function attempt(item: EvalCase): Promise<boolean> {
  const { request, decisions } = item;
  const run = item.edits.length
    ? await withRepoCopy(paths.REPO_ROOT, item.edits, (root) => ask({ request, decisions, root }))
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
  const model = modelFor(process.env);
  const lines = scoreboard(
    loadCases(paths.CASES_FILE),
    listRuns(paths.RUNS_DIR),
    loadGrades(paths.GRADES_FILE),
    model,
  );
  console.log([`Modelo: ${clean(model)}`, '', ...lines].join('\n'));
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
  console.log('Nota registrada em agents/evals/grades.json');
}
