import {
  loadDecisions,
  recordDecision,
  VERDICTS,
  type Decision,
  type Verdict,
} from './decisions.ts';
import { localDay } from './dates.ts';
import { checkRun, findCase, loadCases, recordGrade, type EvalCase } from './evals.ts';
import { readPersona, runIris } from './iris.ts';
import * as paths from './paths.ts';
import { clean, errorText, renderDecision, renderRun } from './render.ts';
import { findIdea, loadRun, saveRun, type Run } from './runs.ts';
import { startTracing, tracingEnabled } from './tracing.ts';

const HELP = `Iris, conselheira de produto. Só lê o repositório; quem decide é você.

  npm run iris -- "pergunta"                                     conversa com a Iris
  npm run iris -- ver <execução>                                 mostra uma resposta anterior
  npm run iris -- decidir <execução>#<n> aceita|recusada|adiada "motivo"
  npm run iris -- avaliar                                        lista os casos de avaliação
  npm run iris -- avaliar <caso...> | todos                      roda os casos (consome o seu plano)
  npm run iris -- nota <caso> <execução> <0|1|2> "motivo"        0 ruim, 1 aceitável, 2 boa`;

type Command = (args: string[]) => void | Promise<void>;

/** `Map`, e não objeto: em objeto, `constructor` e `toString` passariam por comando. */
const COMMANDS = new Map<string, Command>([
  ['ajuda', help],
  ['--help', help],
  ['ver', show],
  ['decidir', decide],
  ['avaliar', evaluate],
  ['nota', grade],
]);

/** Sem argumento, a ajuda; o que não é comando é pergunta. */
export async function runCommand(args: string[]): Promise<void> {
  const [name = 'ajuda', ...rest] = args;
  const command = COMMANDS.get(name);
  await (command ? command(rest) : question(args));
}

function help(): void {
  console.log(HELP);
}

function show([id = '']: string[]): void {
  console.log(renderRun(loadRun(paths.RUNS_DIR, id)));
}

function decide([ref = '', verdict = '', ...words]: string[]): void {
  if (!isVerdict(verdict)) throw new Error(`Use ${VERDICTS.join(', ')}`);
  const reason = words.join(' ').trim();
  if (!reason) throw new Error('Diga o motivo: é com ele que a Iris aprende');
  const decision = recordDecision(paths.DECISIONS_FILE, {
    id: ref,
    idea: findIdea(paths.RUNS_DIR, ref),
    verdict,
    reason,
    now: new Date(),
  });
  console.log(renderDecision(decision));
}

const isVerdict = (value: string): value is Verdict =>
  (VERDICTS as readonly string[]).includes(value);

async function evaluate(names: string[]): Promise<void> {
  const cases = loadCases(paths.CASES_FILE);
  if (names.length === 0) {
    console.log(cases.map((item) => `${item.id.padEnd(28)} ${item.request}`).join('\n'));
    return;
  }
  const chosen = names[0] === 'todos' ? cases : names.map((name) => findCase(cases, name));
  let passed = 0;
  // Um por vez: os provedores gratuitos limitam as chamadas por minuto.
  for (const item of chosen) {
    if (await passes(item)) passed += 1;
  }
  console.log(`\n${passed}/${chosen.length} passaram nas checagens automáticas.`);
  if (passed < chosen.length) process.exitCode = 1;
}

/** Roda um caso e mostra o resultado. Erro num caso não interrompe os outros. */
async function passes(item: EvalCase): Promise<boolean> {
  process.stderr.write(`${item.id}\n`);
  try {
    const run = await ask(item.request, item.decisions);
    const failures = checkRun(item, run);
    console.log(
      [
        `\n# ${item.id}: ${failures.length ? 'FALHOU' : 'passou nas checagens'}`,
        ...failures.map((failure) => `  - ${clean(failure)}`),
        `Critério para a sua nota: ${item.good}\n`,
        renderRun(run, { forEval: true }),
        `Para dar a nota: npm run iris -- nota ${item.id} ${run.id} 0|1|2 "motivo"`,
      ].join('\n'),
    );
    return failures.length === 0;
  } catch (error) {
    console.log(`\n# ${item.id}: ERRO: ${errorText(error)}`);
    return false;
  }
}

function grade([name = '', runId = '', value = '', ...words]: string[]): void {
  const evalCase = findCase(loadCases(paths.CASES_FILE), name);
  if (loadRun(paths.RUNS_DIR, runId).request !== evalCase.request) {
    throw new Error(`A execução ${runId} não é do caso ${name}`);
  }
  if (!/^[012]$/.test(value)) throw new Error('A nota vai de 0 a 2');
  const note = words.join(' ').trim();
  if (!note) throw new Error('Diga o motivo da nota');
  recordGrade(paths.GRADES_FILE, {
    case: name,
    run: runId,
    date: localDay(new Date()),
    grade: Number(value),
    note,
  });
  console.log('Nota registrada em agents/evals/grades.json');
}

async function question(args: string[]): Promise<void> {
  const [first = '', ...rest] = args;
  const request = args.join(' ').trim();
  // Uma palavra só costuma ser comando digitado errado, e perguntar gasta o plano.
  const looksLikeCommand = !/\s/.test(request) || (rest.length > 0 && !/\s/.test(first));
  if (looksLikeCommand) {
    throw new Error(`Comando desconhecido: ${first}. Pergunta vai entre aspas.\n\n${HELP}`);
  }
  const langfuse = tracingEnabled(process.env) ? 'ligado' : 'desligado';
  process.stderr.write(`Iris lendo o projeto (Langfuse ${langfuse})\n`);
  console.log(renderRun(await ask(request, loadDecisions(paths.DECISIONS_FILE))));
}

async function ask(request: string, decisions: Decision[]): Promise<Run> {
  const tracing = await startTracing(process.env);
  try {
    const run = await runIris({
      query: tracing.query,
      root: paths.REPO_ROOT,
      persona: readPersona(paths.PERSONA_FILE),
      env: process.env,
      request,
      decisions,
      onStep: (step) => process.stderr.write(`  · ${clean(step)}\n`),
    });
    saveRun(paths.RUNS_DIR, run);
    return run;
  } finally {
    await tracing.stop();
  }
}
