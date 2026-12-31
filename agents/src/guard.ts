import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export const TOOLS = ['Read', 'Glob', 'Grep', 'Skill'];
export const SKILLS = ['iris-descoberta', 'iris-regras-de-negocio', 'iris-priorizacao'];

/** O .env.example entra junto, por simplicidade: as variáveis estão no ARCHITECTURE.md. */
const isSecret = (name: string) => /^\.env(\.|$)/i.test(name);

/** Resolve links mesmo quando o fim do caminho não existe. */
function real(path: string): string {
  if (existsSync(path)) return realpathSync(path);
  const parent = dirname(path);
  return parent === path ? path : join(real(parent), basename(path));
}

function checkPath(root: string, value: unknown): string | null {
  if (value === undefined) return null;
  if (typeof value !== 'string') return 'Caminho inválido';
  if (value.startsWith('~')) return 'Só é permitido ler dentro do repositório';
  const inside = relative(real(root), real(resolve(root, value)));
  if (inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
    return 'Só é permitido ler dentro do repositório';
  }
  const parts = inside.split(sep);
  if (parts.some(isSecret) || isSecret(basename(value))) return 'Arquivos .env não podem ser lidos';
  if (parts[0]?.toLowerCase() === '.git') return 'A pasta .git não pode ser lida';
  if (/^agents\/(evals|\.runs|test)(\/|$)/i.test(parts.join('/'))) {
    return 'A avaliação e as respostas anteriores não podem ser lidas';
  }
  return null;
}

/** Busca: o padrão de arquivos também não pode sair do repositório. */
function checkSearch(root: string, files: unknown, path: unknown): string | null {
  if (typeof files === 'string') {
    if (isAbsolute(files) || files.startsWith('~') || /(^|[/{,])\.\.(\/|$)/.test(files)) {
      return 'O padrão deve ser relativo ao repositório';
    }
    if (/\.env/i.test(files)) return 'Arquivos .env não podem ser lidos';
  }
  return checkPath(root, path);
}

type Check = (root: string, args: Record<string, unknown>) => string | null;

const CHECKS = new Map<string, Check>([
  ['StructuredOutput', () => null],
  [
    'Skill',
    (_root, { skill }) =>
      SKILLS.includes(String(skill)) ? null : 'Só as skills da Iris são permitidas',
  ],
  [
    'Read',
    (root, { file_path: path }) =>
      path === undefined ? 'Caminho inválido' : checkPath(root, path),
  ],
  ['Glob', (root, { pattern, path }) => checkSearch(root, pattern, path)],
  ['Grep', (root, { glob, path }) => checkSearch(root, glob, path)],
]);

/**
 * Motivo para negar a chamada, ou null. É a segunda barreira, além das regras do SDK: o que não
 * está na lista é negado, então uma ferramenta nova do SDK não entra sozinha.
 * Só vê a chamada, não o resultado: numa busca pela raiz, quem tira os arquivos bloqueados do
 * resultado são as regras de `disallowedTools`.
 */
export function denyReason(root: string, tool: string, input: unknown): string | null {
  const check = CHECKS.get(tool);
  if (!check) return `A ferramenta ${tool} não é permitida: a Iris só lê`;
  return check(root, (input ?? {}) as Record<string, unknown>);
}
