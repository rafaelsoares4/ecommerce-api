import { existsSync, realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { insideRepo } from '../../core/read-guard.ts';
import { checkoutRoot } from './checkout.ts';
import { grep, sed } from './files.ts';
import { gh, git } from './git.ts';
import { npm, npx } from './npm.ts';
import { checkFile, firstReason, isFlag, reads, type Place, type Rule } from './rule.ts';
import { parseShell, ShellError, type Part } from './shell.ts';

const free: Rule = () => null;

const COMMANDS = new Map<string, Rule>([
  ['cat', reads(/^-[nbsetv]+$/)],
  ['head', reads(/^-([nc]?\d+|[nc])$/)],
  ['tail', reads(/^-([nc]?\d+|[nc])$/)],
  ['wc', reads(/^-[lwcm]+$/)],
  ['cut', reads(/^-[cdfs][^=/]*$/)],
  ['ls', reads(/^-[laRhSt1dF]+$/)],
  ['sort', reads(/^-[nrufbk\d,]+$/)],
  // O segundo arquivo do uniq é de saída.
  ['uniq', reads(/^-[cdu]+$/, 1)],
  ['tr', free],
  ['echo', free],
  ['pwd', free],
  ['true', free],
  // Com barra, o man abre o arquivo em vez da página do manual.
  [
    'man',
    (args) => (args.length === 1 && /^[a-z0-9][\w-]*$/i.test(args[0] ?? '') ? null : 'só man nome'),
  ],
  ['col', (args) => (args.join(' ') === '-b' ? null : 'só col -b')],
  ['grep', grep],
  ['sed', sed],
  ['git', git],
  ['gh', gh],
  ['npm', npm],
  ['npx', npx],
]);

/** As variáveis de que os testes precisam, com o valor preso ao formato esperado. */
const VARIABLES = new Map([
  ['DOCKER_HOST', /^unix:\/\/(\$HOME|\/Users\/[^/]+)\/\.colima\/default\/docker\.sock$/],
  ['TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE', /^\/var\/run\/docker\.sock$/],
  ['PATH', /^(~|\$HOME|\/Users\/[^/]+)\/\.nvm\/versions\/node\/v[\d.]+\/bin:\$PATH$/],
]);

function checkVariable(word: string): string | null {
  const [name = '', ...value] = word.split('=');
  return VARIABLES.get(name)?.test(value.join('=')) ? null : `a variável ${name} não é permitida`;
}

export function checkBash(root: string, command: unknown, start: string): string | null {
  if (typeof command !== 'string' || !command.trim()) return 'Comando inválido';
  try {
    const parts = parseShell(command);
    let cwd = existsSync(start) ? realpathSync(start) : start;
    if (parts[0]?.words[0] === 'cd') {
      const folder = enter(root, cwd, parts.shift(), parts[0]?.after);
      if ('denied' in folder) return `Comando recusado: ${folder.denied}`;
      cwd = folder.path;
    }
    if ('denied' in insideRepo(root, cwd)) return 'Comando recusado: a pasta atual é de fora';
    // Num worktree, as regras valem a partir dele: o npm da raiz, o node_modules e a leitura.
    const checkout = checkoutRoot(root, cwd);
    const reason = parts
      .map((part) => checkPart(part, { root: checkout, cwd, piped: part.after === '|' }))
      .find((result) => result !== null);
    return reason ? `Comando recusado: ${reason}` : null;
  } catch (error) {
    if (error instanceof ShellError) return `Comando recusado: ${error.message}`;
    throw error;
  }
}

/** `cd` só no começo, com `&&` e para uma pasta que existe: assim a pasta conferida é a real. */
function enter(
  root: string,
  cwd: string,
  part: Part | undefined,
  next = '&&',
): { path: string } | { denied: string } {
  const [, target = '', ...extra] = part?.words ?? [];
  const path = resolve(cwd, target);
  if (!target || isFlag(target) || target === '-' || extra.length > 0 || next !== '&&') {
    return { denied: 'cd só no começo, com uma pasta e seguido de &&' };
  }
  const denied = checkFile(target, { root, cwd, piped: false });
  if (denied) return { denied };
  // O caminho real evita que `..` depois de um atalho leve a outro lugar.
  return existsSync(path) && statSync(path).isDirectory()
    ? { path: realpathSync(path) }
    : { denied: 'a pasta do cd não existe' };
}

/**
 * `^` e `~` fora de aspas são curingas no zsh com EXTENDED_GLOB: `grep .en^x arquivo` viraria uma
 * lista de arquivos. O git precisa deles em `HEAD^` e `HEAD~2`, e só nessa forma.
 */
function checkBare({ words, bare, quoted }: Part, first: number): string | null {
  const revision = (i: number) =>
    words[first] === 'git' && !quoted.has(i) && !/[~^](?![~^\d:]|\.\.|$)/.test(bare[i] ?? '');
  return bare.some((text, i) => i > first && /[~^]/.test(text) && !revision(i))
    ? '^ e ~ só entre aspas, ou numa revisão do git como HEAD~1'
    : null;
}

function checkPart(part: Part, place: Place): string | null {
  const { words, quoted } = part;
  const isExport = words[0] === 'export';
  const first = words.findIndex((word) => !/^[A-Z_]+=/.test(word));
  const variables = isExport || first < 0 ? words.length : first;
  // Com aspas, o shell não vê uma variável (vira nome de comando) nem troca o `~`.
  if ([...quoted].some((i) => i < variables)) return 'a variável vai sem aspas';
  if (isExport) {
    return words.length > 1 ? firstReason(words.slice(1), checkVariable) : 'export sem valor';
  }
  if (first < 0) return firstReason(words, checkVariable);
  const [name = '', ...args] = words.slice(first);
  const rule = COMMANDS.get(name);
  return (
    firstReason(words.slice(0, first), checkVariable) ??
    checkBare(part, first) ??
    (rule ? rule(args, place) : `${name} não está na lista do Rev`)
  );
}
