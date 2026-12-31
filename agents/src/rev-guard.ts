import { existsSync, realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { checkPattern, insideRepo } from './guard.ts';
import { parseShell, ShellError, type Part } from './shell.ts';

/**
 * A barreira do Rev: hook PreToolUse declarado em `.claude/agents/rev.md`, que só vale enquanto ele
 * roda. O que não está na lista é negado.
 *
 * Limite conhecido: os testes e scripts do projeto executam o código da mudança, e o que esse
 * código faz não passa por aqui. Por isso o Rev só revisa código de quem o usuário confia.
 */

/** Os domínios oficiais de `docs/review/sources/README.md`; um teste confere que são os mesmos. */
export const REVIEW_DOMAINS = [
  'docs.nestjs.com',
  'fastify.dev',
  'prisma.io',
  'postgresql.org',
  'zod.dev',
  'typescriptlang.org',
  'typescript-eslint.io',
  'github.com',
  'docs.bullmq.io',
  'owasp.org',
  'cheatsheetseries.owasp.org',
  'nodejs.org',
  'redis.io',
  'docs.github.com',
  'docs.npmjs.com',
  'code.claude.com',
  'langfuse.com',
  'jestjs.io',
  'node.testcontainers.org',
];

interface Place {
  root: string;
  cwd: string;
  /** Recebe a saída de outro comando, então pode ficar sem arquivo. */
  piped: boolean;
}
type Rule = (args: string[], place: Place) => string | null;

const isFlag = (word: string) => word.startsWith('-') && word !== '-';

function checkFile(word: string, { root, cwd }: Place): string | null {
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

const firstReason = (words: string[], check: (word: string) => string | null): string | null =>
  words.map(check).find((reason) => reason !== null) ?? null;

/** As opções são uma lista de permitidas: abreviação e forma nova ficam de fora sozinhas. */
const checkFlags = (args: string[], allowed: RegExp): string | null =>
  firstReason(args.filter(isFlag), (flag) =>
    allowed.test(flag) ? null : `a opção ${flag} não está na lista`,
  );

/** O que não é opção conta como arquivo, inclusive o valor de uma opção: sobra rigor, não falta. */
const reads =
  (flags: RegExp, maxFiles = Infinity): Rule =>
  (args, place) => {
    const files = args.filter((word) => !isFlag(word));
    if (files.length > maxFiles) return 'argumentos demais';
    return checkFlags(args, flags) ?? firstReason(files, (word) => checkFile(word, place));
  };

/** O `grep -r` abre também um `.env` que ache no caminho; o `git grep` pula o que é ignorado. */
const SEARCHABLE = /^(agents\/)?node_modules(\/|$)/;

/** Sem `-e` nem `-f`: assim o primeiro argumento é sempre o padrão, e o resto, arquivos. */
const grep: Rule = (args, place) => {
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

const sed: Rule = (args, place) => {
  const [flag, script = '', ...files] = args;
  if (flag !== '-n' || !/^\d+(,(\d+|\$))?p$/.test(script) || files.some(isFlag)) {
    return "só a forma sed -n 'início,fimp' arquivo";
  }
  return firstReason(files, (word) => checkFile(word, place));
};

const DIFF_FLAGS =
  /^(--|-U\d+|-[pwbs]+|-[SG].+|--(stat|numstat|shortstat|name-only|name-status|cached|staged|check|no-color)|--diff-filter=.*)$/;
const LOG_FLAGS =
  /^(--|-\d+|-n|-U\d+|-[pws]+|-[SGL].+|--(stat|numstat|shortstat|name-only|name-status|oneline|no-color|no-merges|merges|graph|follow)|--(format|pretty|author|since|until|grep|date|diff-filter)=.*)$/;

/**
 * Uma lista por subcomando: a mesma letra muda de sentido (no `blame`, `-S` lê um arquivo). O
 * `git grep --untracked` fica de fora: se a mudança tirar o `.env` do `.gitignore`, ele o lê.
 */
const GIT_READS = new Map<string, RegExp>([
  ['diff', DIFF_FLAGS],
  ['show', LOG_FLAGS],
  ['log', LOG_FLAGS],
  ['blame', /^(--|-[wse]+|-L.+)$/],
  ['grep', /^(--|-[nlicwhpEFPe]+|-[ABC]\d+|--cached)$/],
  ['ls-files', /^(--|-[osm]+|--(others|cached|modified|exclude-standard))$/],
  ['ls-tree', /^(--|-[rtdl]+|--name-only)$/],
  ['merge-base', /^$/],
  ['rev-parse', /^--(short|abbrev-ref|show-toplevel)$/],
  ['status', /^(-[sb]+|--(short|porcelain|branch))$/],
]);

const git: Rule = (args) => {
  const [action = '', ...rest] = args;
  if (args.join(' ') === 'branch --show-current') return null;
  const flags = GIT_READS.get(action);
  if (!flags) return `git ${action} não é leitura`;
  // Caminho de fora faria o `git diff` comparar arquivos soltos do disco.
  const outside = rest.find(
    (word) =>
      /^[/~]|\$(HOME|PWD|PATH)|(^|[/:])\.\.(\/|$)/.test(word) || /(^|[/:])\.env/i.test(word),
  );
  return outside ? `git com ${outside} não é permitido` : checkFlags(rest, flags);
};

const gh: Rule = ([group, action = '', ...rest]) =>
  group === 'pr' &&
  ['view', 'diff', 'checks', 'list'].includes(action) &&
  rest.every((word) => /^(\d+|--name-only|--comments|--json|[a-zA-Z]+(,[a-zA-Z]+)*)$/.test(word))
    ? null
    : 'do gh, só pr view, diff, checks e list, com o número e --json campo,campo';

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

const npm: Rule = (args, place) => {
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
      .every((word) => /^(--test-name-pattern=.*|test\/[\w-]+\.test\.ts)$/.test(word))
      ? null
      : 'em agents, só test/<nome>.test.ts e --test-name-pattern=';
  }
  return reads(flags)(rest.slice(1), place);
};

/** O padrão dos scripts do projeto, o único com chaves: conferido pelas duas pastas dele. */
const PROJECT_FILES = '{src,test}/**/*.ts';

const npx: Rule = ([tool, first, ...rest], place) => {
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

function checkBash(root: string, command: unknown, start: string): string | null {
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
    const reason = parts
      .map((part) => checkPart(part, { root, cwd, piped: part.after === '|' }))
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

function checkPart({ words, quoted }: Part, place: Place): string | null {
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
    (rule ? rule(args, place) : `${name} não está na lista do Rev`)
  );
}

function checkUrl(value: unknown): string | null {
  const url = typeof value === 'string' && URL.canParse(value) ? new URL(value) : null;
  const host = url?.hostname.replace(/^www\./, '') ?? '';
  if (url?.protocol !== 'https:' || !REVIEW_DOMAINS.includes(host)) {
    return 'Só os domínios oficiais de docs/review/sources/README.md';
  }
  // Um endereço longo serve para levar dados embora, não para ler documentação.
  return url.href.length > 250 || url.search.length > 100 || url.username || url.password
    ? 'Endereço com dados demais'
    : null;
}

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

// A entrada do hook é `rev-hook.ts`. Chamado direto, este arquivo não negaria nada, em silêncio.
if (import.meta.main) process.exit(2);
