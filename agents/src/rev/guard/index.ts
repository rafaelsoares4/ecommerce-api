import { checkPattern, insideRepo } from '../../core/read-guard.ts';
import { checkBash } from './bash.ts';
import { checkUrl } from './web.ts';

/**
 * A barreira do Rev: hook PreToolUse declarado em `.claude/agents/rev.md`, que só vale enquanto ele
 * roda. O que não está na lista é negado.
 *
 * Limite conhecido: os testes e scripts do projeto executam o código da mudança, e o que esse
 * código faz não passa por aqui. Por isso o Rev só revisa código de quem o usuário confia.
 */

function checkRead(root: string, value: unknown): string | null {
  if (typeof value !== 'string') return 'Caminho inválido';
  const result = insideRepo(root, value);
  return 'denied' in result ? result.denied : null;
}

/** Um filtro explícito alcança arquivo ignorado pelo git, como `.env.staging`: só extensão conhecida. */
const GREP_FILES = new RegExp(
  String.raw`^[\w./*-]*\.(EXT|\{EXT(,EXT)*\})$`.replaceAll(
    'EXT',
    '(ts|mts|cts|js|mjs|cjs|json|md|prisma|sql|ya?ml)',
  ),
);

/** Busca: quem tira os `.env` do resultado são as regras do `.claude/settings.json`. */
const checkSearch = (root: string, files: unknown, path: unknown) =>
  checkPattern(files) ?? (path === undefined ? null : checkRead(root, path));

/** Motivo para negar a chamada do Rev, ou null. */
export function denyRev(root: string, tool: string, input: unknown, cwd = root): string | null {
  const args = (input ?? {}) as Record<string, unknown>;
  if (tool === 'Read') return checkRead(root, args.file_path);
  if (tool === 'Glob') return checkSearch(root, args.pattern, args.path);
  if (tool === 'Grep') {
    const { glob } = args;
    if (glob !== undefined && !(typeof glob === 'string' && GREP_FILES.test(glob))) {
      return 'O filtro do Grep termina numa extensão de código ou de documentação';
    }
    return checkSearch(root, args.glob, args.path);
  }
  if (tool === 'Bash') return checkBash(root, args.command, cwd);
  if (tool === 'WebFetch') return checkUrl(args.url);
  if (tool === 'SubagentHandback') return null;
  return `A ferramenta ${tool} não é permitida ao Rev`;
}

// A entrada do hook é `../hook.ts`. Chamado direto, este arquivo não negaria nada, em silêncio.
if (import.meta.main) process.exit(2);
