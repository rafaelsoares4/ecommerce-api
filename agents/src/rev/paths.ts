import { join } from 'node:path';
import { AGENTS_DIR, REPO_ROOT, RUNS_DIR as BASE } from '../core/paths.ts';

export const RUNS_DIR = join(BASE, 'rev');
export const PERSONA_FILE = join(REPO_ROOT, '.claude/agents/rev.md');
export const CASES_FILE = join(AGENTS_DIR, 'evals/rev/cases.json');
