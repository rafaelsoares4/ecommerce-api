import { realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const AGENTS_DIR = realpathSync(resolve(import.meta.dirname, '../..'));
export const REPO_ROOT = resolve(AGENTS_DIR, '..');
export const RUNS_DIR = join(AGENTS_DIR, '.runs');
