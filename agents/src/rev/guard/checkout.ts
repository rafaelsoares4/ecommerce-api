import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';

/**
 * Os worktrees que o git registrou. A lista fica no `.git` da pasta principal, que nenhuma mudança
 * revisada traz: uma pasta com `package.json` próprio não consegue se passar por worktree.
 */
function worktrees(root: string): string[] {
  const registry = join(root, '.git/worktrees');
  if (!existsSync(registry)) return [];
  return (
    readdirSync(registry)
      .map((name) => join(registry, name, 'gitdir'))
      .filter((file) => existsSync(file))
      .map((file) => resolve(dirname(file), readFileSync(file, 'utf8').trim()))
      // Worktree apagado à mão continua registrado até o `git worktree prune`.
      .filter((gitFile) => existsSync(gitFile))
      .map((gitFile) => realpathSync(dirname(gitFile)))
  );
}

/** A raiz que vale para `cwd`: a do worktree em que ele está ou, fora de um, a do repositório. */
export function checkoutRoot(root: string, cwd: string): string {
  const [deepest = root] = worktrees(root)
    .filter((path) => path.startsWith(`${root}${sep}`))
    .filter((path) => cwd === path || cwd.startsWith(`${path}${sep}`))
    .sort((a, b) => b.length - a.length);
  return deepest;
}
