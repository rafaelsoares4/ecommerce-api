import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { insideRepo } from '../../core/read-guard.ts';
import { checkFile, checkFlags, firstReason, isFlag, type Rule } from './rule.ts';

/** O `grep -r` abre também um `.env` que ache no caminho; o `git grep` pula o que é ignorado. */
const SEARCHABLE = /^(agents\/)?node_modules(\/|$)/;

/** Sem `-e` nem `-f`: assim o primeiro argumento é sempre o padrão, e o resto, arquivos. */
export const grep: Rule = (args, place) => {
  const reason = checkFlags(args, /^(-[nivclowEFHhqsxr]+|-[ABCm]\d+|--(in|ex)clude=[\w*.-]+)$/);
  if (reason) return reason;
  const [, ...files] = args.filter((word) => !isFlag(word));
  if (files.length === 0 && !place.piped) return 'grep precisa de um arquivo; na pasta, git grep';
  const denied = firstReason(files, (word) => checkFile(word, place));
  if (denied) return denied;
  if (!args.some((word) => /^-[a-zA-Z]*r/.test(word))) {
    // O grep da sessão pode ser outro programa, que lê a pasta mesmo sem `-r`.
    const folder = files.some((word) =>
      statSync(resolve(place.cwd, word), { throwIfNoEntry: false })?.isDirectory(),
    );
    return folder ? 'grep sem -r só em arquivo; na pasta, git grep' : null;
  }
  const outside = files.some((word) => {
    const result = insideRepo(place.root, word, place.cwd);
    return 'denied' in result || !SEARCHABLE.test(result.path);
  });
  return files.length === 0 || outside
    ? 'grep -r só em node_modules; no resto, git grep, e Read nos arquivos novos'
    : null;
};

export const sed: Rule = (args, place) => {
  const [flag, script = '', ...files] = args;
  if (flag !== '-n' || !/^\d+(,(\d+|\$))?p$/.test(script) || files.some(isFlag)) {
    return "só a forma sed -n 'início,fimp' arquivo";
  }
  return firstReason(files, (word) => checkFile(word, place));
};
