import { join } from 'node:path';
import { AGENTS_DIR, REPO_ROOT, RUNS_DIR as BASE } from '../core/paths.ts';

export const RUNS_DIR = BASE;
export const PERSONA_FILE = join(REPO_ROOT, '.claude/agents/iris.md');
export const SKILLS_DIR = join(REPO_ROOT, '.claude/skills');
export const DECISIONS_FILE = join(REPO_ROOT, 'docs/product/decisions.json');
export const CASES_FILE = join(AGENTS_DIR, 'evals/iris/cases.json');
export const GRADES_FILE = join(AGENTS_DIR, 'evals/iris/grades.json');
