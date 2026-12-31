import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

/** Troca um trecho, que precisa aparecer uma vez só: se o código mudar, o caso quebra no teste. */
export const editSchema = z.object({
  file: z.string(),
  find: z.string().min(1),
  replace: z.string(),
});
export type Edit = z.infer<typeof editSchema>;

export function applyEdit(content: string, { file, find, replace }: Edit): string {
  const parts = content.split(find);
  if (parts.length !== 2) {
    throw new Error(`${file}: o trecho aparece ${parts.length - 1} vezes, e deveria ser uma`);
  }
  return parts.join(replace);
}

/**
 * Cópia temporária do que o git acompanha, com as trocas aplicadas. Os casos de avaliação mexem
 * nela, nunca no repositório. Os gabaritos ficam de fora, e o `.env` não vai porque é ignorado.
 */
export async function withRepoCopy<T>(
  root: string,
  edits: Edit[],
  work: (copy: string) => Promise<T>,
): Promise<T> {
  const copy = realpathSync(mkdtempSync(join(tmpdir(), 'agentes-')));
  try {
    const list = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
      cwd: root,
      encoding: 'utf8',
    });
    // Com barra no fim é outro repositório aqui dentro, como uma worktree: não é deste projeto.
    const files = list
      .split('\0')
      .filter((file) => file && !file.endsWith('/') && !file.startsWith('agents/evals/'))
      .filter((file) => existsSync(join(root, file)));
    for (const file of files) cpSync(join(root, file), join(copy, file));
    for (const edit of edits) {
      const target = join(copy, edit.file);
      writeFileSync(target, applyEdit(readFileSync(target, 'utf8'), edit));
    }
    return await work(copy);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}
