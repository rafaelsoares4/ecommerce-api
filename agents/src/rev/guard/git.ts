import { checkFlags, type Rule } from './rule.ts';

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

export const git: Rule = (args) => {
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

export const gh: Rule = ([group, action = '', ...rest]) =>
  group === 'pr' &&
  ['view', 'diff', 'checks', 'list'].includes(action) &&
  rest.every((word) => /^(\d+|--name-only|--comments|--json|[a-zA-Z]+(,[a-zA-Z]+)*)$/.test(word))
    ? null
    : 'do gh, só pr view, diff, checks e list, com o número e --json campo,campo';
