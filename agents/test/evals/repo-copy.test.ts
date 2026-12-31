import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO_ROOT } from '../../src/core/paths.ts';
import { withRepoCopy } from '../../src/evals/repo-copy.ts';

test('a cópia não leva gabarito nem .env, e some no fim, mesmo com erro', async () => {
  let folder = '';
  await assert.rejects(
    withRepoCopy(REPO_ROOT, [], (copy) => {
      folder = copy;
      assert.ok(existsSync(join(copy, 'package.json')));
      for (const file of ['agents/evals', '.env', 'agents/.env', '.git', 'node_modules']) {
        assert.ok(!existsSync(join(copy, file)), file);
      }
      writeFileSync(join(copy, 'x'), '');
      return Promise.reject(new Error('falhou'));
    }),
    /falhou/,
  );
  assert.ok(!existsSync(folder));
});

test('um repositório aninhado, como uma worktree, fica de fora da cópia', async () => {
  const root = mkdtempSync(join(tmpdir(), 'copia-'));
  const nested = join(root, 'worktree');
  mkdirSync(nested);
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd });
  git(root, 'init', '-q');
  git(nested, 'init', '-q');
  writeFileSync(join(root, 'a.txt'), 'x');
  writeFileSync(join(nested, 'b.txt'), 'x');
  await withRepoCopy(root, [], (copy) => {
    assert.ok(existsSync(join(copy, 'a.txt')) && !existsSync(join(copy, 'worktree')));
    return Promise.resolve();
  });
});
