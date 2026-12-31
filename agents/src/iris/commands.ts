import { checkLangfuse, tracingEnabled } from '../core/tracing.ts';
import { ask } from './ask.ts';
import { loadDecisions, recordDecision, VERDICTS, type Verdict } from './decisions.ts';
import { board, evaluate, grade } from './eval-commands.ts';
import * as paths from './paths.ts';
import { renderDecision, renderRun } from './render.ts';
import { findIdea, loadRun } from './runs.ts';

const HELP = `Iris, conselheira de produto. Só lê o repositório; quem decide é você.

  npm run iris -- "pergunta"                                     conversa com a Iris
  npm run iris -- ver <execução>                                 mostra uma resposta anterior
  npm run iris -- decidir <execução>#<n> aceita|recusada|adiada "motivo"
  npm run iris -- avaliar                                        lista os casos de avaliação
  npm run iris -- avaliar <caso...> | todos | pendentes [--vezes 3]
                                                                 roda cada caso 3 vezes (usa a sua cota)
  npm run iris -- placar                                         resultado e o que espera a sua nota
  npm run iris -- nota <caso> <execução> passa|nao-passa "motivo"
  npm run iris -- langfuse                                       confere as chaves, sem gastar pergunta`;

type Command = (args: string[]) => void | Promise<void>;

/** `Map`, e não objeto: em objeto, `constructor` e `toString` passariam por comando. */
const COMMANDS = new Map<string, Command>([
  ['ajuda', help],
  ['--help', help],
  ['ver', show],
  ['decidir', decide],
  ['avaliar', evaluate],
  ['placar', board],
  ['nota', grade],
  ['langfuse', langfuse],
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

async function langfuse(): Promise<void> {
  console.log(await checkLangfuse(process.env));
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
  console.log(renderRun(await ask({ request, decisions: loadDecisions(paths.DECISIONS_FILE) })));
}
