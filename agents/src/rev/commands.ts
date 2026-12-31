import { REPO_ROOT } from '../core/paths.ts';
import { newRunId } from '../core/run-store.ts';
import { readPersona } from '../core/runner.ts';
import { clean } from '../core/text.ts';
import { startTracing } from '../core/tracing.ts';
import { parseEvaluate, planCases, runCases } from '../evals/cases.ts';
import {
  loadRevCases,
  passed,
  revModel,
  revVersion,
  reviewCase,
  scoreboard,
  summarize,
  type RevCase,
} from './evals.ts';
import * as paths from './paths.ts';
import { listRuns, saveRun, type RevRun } from './runs.ts';

const HELP = `Casos de avaliação do Rev. A revisão de verdade é pelo agente rev, no Claude Code.

  npm --prefix agents run rev -- avaliar                  lista os casos
  npm --prefix agents run rev -- avaliar <caso...> | todos | pendentes [--vezes 1]
                                                          roda os casos (usa a sua cota)
  npm --prefix agents run rev -- placar                   o que já rodou nesta versão do papel`;

type Command = (args: string[]) => void | Promise<void>;

const COMMANDS = new Map<string, Command>([
  ['ajuda', () => console.log(HELP)],
  ['avaliar', evaluate],
  ['placar', board],
]);

export async function runCommand([name = 'ajuda', ...args]: string[]): Promise<void> {
  const command = COMMANDS.get(name);
  if (!command) throw new Error(`Comando desconhecido: ${name}\n\n${HELP}`);
  await command(args);
}

/** As execuções deste modelo e desta versão: as outras mediram outro Rev. */
function current() {
  const persona = readPersona(paths.PERSONA_FILE);
  const model = revModel(process.env);
  const version = revVersion(persona);
  const runs = listRuns(paths.RUNS_DIR).filter(
    (run) => run.model === model && run.version === version,
  );
  return { persona, model, version, runs };
}

async function evaluate(args: string[]): Promise<void> {
  const cases = loadRevCases(paths.CASES_FILE);
  const { names, times } = parseEvaluate(args, 1);
  if (names.length === 0) {
    console.log(cases.map((item) => `${item.id.padEnd(28)} ${item.intent}`).join('\n'));
    return;
  }
  const { persona, model, version, runs } = current();
  const alreadyRun = (item: RevCase) => runs.filter((run) => run.case === item.id).length;
  const plan = planCases({ names, times, cases, alreadyRun });
  const done: RevRun[] = [];
  const tracing = await startTracing(process.env, 'rev');
  try {
    const { summary, failed } = await runCases(plan, async (revCase) => {
      const { query } = tracing;
      const result = await reviewCase({
        query,
        root: REPO_ROOT,
        persona,
        env: process.env,
        revCase,
      });
      const run = { id: newRunId(), case: revCase.id, model, version, ...result };
      saveRun(paths.RUNS_DIR, run);
      done.push(run);
      console.log(describe(run, revCase.defect));
      return passed(run);
    });
    console.log(`\n${summary.join('\n')}\n\n${summarize(done)}`);
    if (failed) process.exitCode = 1;
  } finally {
    await tracing.stop();
  }
}

function board(): void {
  const { model, version, runs } = current();
  const lines = scoreboard(loadRevCases(paths.CASES_FILE), runs);
  const title = `Modelo: ${clean(model)} · versão do papel: ${version}`;
  console.log([title, '', ...lines, '', summarize(runs)].join('\n'));
}

function describe(run: RevRun, defect = 'mudança limpa'): string {
  const verdict = run.found === null ? 'limpo' : run.found ? 'ACHOU' : 'NÃO ACHOU';
  const points = run.review.points.map(
    (point) => `  - ${point.priority} ${point.file}:${point.line} ${point.title}`,
  );
  const title = `\n# ${run.case}: ${verdict}, ${run.falseAlarms} alarmes falsos`;
  return clean([title, `Esperado: ${defect}`, ...points].join('\n'));
}
