import { insideRepo } from '../../core/read-guard.ts';
import { reads, type Place, type Rule } from './rule.ts';

const plainName: Rule = (args) =>
  args.every((word) => /^@?[a-z0-9][\w./-]*$/i.test(word) && !word.includes('..'))
    ? null
    : 'só nomes simples, sem opções';

const none = /^$/;
/** O que cada script aceita depois do `--`. */
const NPM_SCRIPTS = new Map<string, RegExp | null>([
  ['typecheck', null],
  ['format:check', null],
  ['lint', none],
  ['test', /^(-t|-i|--runInBand|--verbose|--(testPathPatterns|testNamePattern)=.*)$/],
  ['test:e2e', /^(-t|--verbose|--(testPathPatterns|testNamePattern)=.*)$/],
]);

/** O pacote em que o npm vai rodar. Fora destes dois, um `npm test` roda script de terceiro. */
function npmPackage({ root, cwd }: Place): 'api' | 'agents' | null {
  const folder = insideRepo(root, cwd);
  if ('denied' in folder) return null;
  return folder.path === '' ? 'api' : folder.path === 'agents' ? 'agents' : null;
}

export const npm: Rule = (args, place) => {
  let target = npmPackage(place);
  const prefixed = args[0] === '--prefix' && args[1] === 'agents' && target === 'api';
  if (prefixed) target = 'agents';
  if (!target) return 'npm só na raiz ou em agents';
  const words = prefixed ? args.slice(2) : args;
  const [action = '', ...rest] = words.filter((word) => !['-s', '--silent'].includes(word));
  if (action === 'ls') return plainName(rest, place);
  const script = action === 'run' ? (rest.shift() ?? '') : action;
  const flags = NPM_SCRIPTS.get(script);
  if (flags === undefined || (action !== 'run' && action !== 'test')) {
    return `npm: só ${[...NPM_SCRIPTS.keys()].join(', ')} e ls`;
  }
  if (rest.length === 0) return null;
  if (flags === null || rest[0] !== '--') return 'estes argumentos não são permitidos';
  // Em agents, o `node --test` executa qualquer arquivo que receber.
  if (script === 'test' && target === 'agents') {
    return rest
      .slice(1)
      .every((word) => /^(--test-name-pattern=.*|test\/([\w-]+\/)?[\w-]+\.test\.ts)$/.test(word))
      ? null
      : 'em agents, só test/<pasta>/<nome>.test.ts e --test-name-pattern=';
  }
  return reads(flags)(rest.slice(1), place);
};

/** O padrão dos scripts do projeto, o único com chaves: conferido pelas duas pastas dele. */
const PROJECT_FILES = '{src,test}/**/*.ts';

export const npx: Rule = ([tool, first, ...rest], place) => {
  if (!npmPackage(place)) return 'npx só na raiz ou em agents';
  if (tool === 'prettier' && first === '--check') {
    const files = rest.flatMap((word) => (word === PROJECT_FILES ? ['src', 'test'] : [word]));
    return reads(none)(files, place);
  }
  const project = rest.length === 0 || rest.join(' ') === '-p agents';
  return tool === 'tsc' && first === '--noEmit' && project
    ? null
    : 'npx: só prettier --check e tsc --noEmit [-p agents]';
};
