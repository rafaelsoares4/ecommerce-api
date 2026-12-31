import { insideRepo } from '../../core/read-guard.ts';

export interface Place {
  /** A pasta principal ou o worktree em que o comando roda. */
  root: string;
  cwd: string;
  /** Recebe a saída de outro comando, então pode ficar sem arquivo. */
  piped: boolean;
}
export type Rule = (args: string[], place: Place) => string | null;

export const isFlag = (word: string) => word.startsWith('-') && word !== '-';

export function checkFile(word: string, { root, cwd }: Place): string | null {
  if (word === '-' || word === '/dev/null') return null;
  if (word.includes('$')) return 'use o caminho relativo ao repositório';
  // Cada programa lê chaves e barra invertida do seu jeito, e o caminho conferido seria outro.
  // O `^` e o `~` são curingas no zsh com EXTENDED_GLOB.
  if (/[{}\\^~]/.test(word)) return 'chaves, barra invertida, ^ e ~ não entram em caminho';
  // `atalho/..` é lido de um jeito pelo sistema e de outro por `resolve`.
  const folders = word.split('/').filter((name) => name !== '' && name !== '.');
  if (folders.some((name, i) => name === '..' && i > 0 && folders[i - 1] !== '..')) {
    return '".." só no começo do caminho';
  }
  if (/[*?[]/.test(word) && folders.includes('..')) return 'padrão que sai do repositório';
  const result = insideRepo(root, word, cwd);
  return 'denied' in result ? result.denied : null;
}

export const firstReason = (
  words: string[],
  check: (word: string) => string | null,
): string | null => words.map(check).find((reason) => reason !== null) ?? null;

/** As opções são uma lista de permitidas: abreviação e forma nova ficam de fora sozinhas. */
export const checkFlags = (args: string[], allowed: RegExp): string | null =>
  firstReason(args.filter(isFlag), (flag) =>
    allowed.test(flag) ? null : `a opção ${flag} não está na lista`,
  );

/** O que não é opção conta como arquivo, inclusive o valor de uma opção: sobra rigor, não falta. */
export const reads =
  (flags: RegExp, maxFiles = Infinity): Rule =>
  (args, place) => {
    const files = args.filter((word) => !isFlag(word));
    if (files.length > maxFiles) return 'argumentos demais';
    return checkFlags(args, flags) ?? firstReason(files, (word) => checkFile(word, place));
  };
