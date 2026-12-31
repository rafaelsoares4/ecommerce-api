import { realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const AGENTS_DIR = realpathSync(resolve(import.meta.dirname, '..'));
export const REPO_ROOT = resolve(AGENTS_DIR, '..');
export const RUNS_DIR = join(AGENTS_DIR, '.runs');
export const PERSONA_FILE = join(REPO_ROOT, '.claude/agents/iris.md');
export const DECISIONS_FILE = join(REPO_ROOT, 'docs/product/decisions.json');
export const CASES_FILE = join(AGENTS_DIR, 'evals/cases.json');
export const GRADES_FILE = join(AGENTS_DIR, 'evals/grades.json');
export const REV_PERSONA_FILE = join(REPO_ROOT, '.claude/agents/rev.md');
export const REV_CASES_FILE = join(AGENTS_DIR, 'evals/rev-cases.json');
