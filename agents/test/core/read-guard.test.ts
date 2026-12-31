import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { denyReason } from '../../src/core/read-guard.ts';

const base = realpathSync(mkdtempSync(join(tmpdir(), 'iris-')));
const root = join(base, 'repo');
mkdirSync(join(root, 'src'), { recursive: true });
mkdirSync(join(base, 'repo-vizinho'));
writeFileSync(join(root, 'src/a.ts'), 'x');
writeFileSync(join(root, '.env'), 'SEGREDO=1');
writeFileSync(join(base, 'fora.txt'), 'x');
symlinkSync(join(base, 'fora.txt'), join(root, 'atalho.txt'));
symlinkSync(join(root, '.env'), join(root, 'inocente.txt'));

const skills = ['iris-descoberta'];
const allowed: [string, unknown][] = [
  ['Read', { file_path: join(root, 'src/a.ts') }],
  ['Read', { file_path: 'src/a.ts' }],
  ['Glob', { pattern: 'src/**/*.ts' }],
  ['Grep', { pattern: 'process.env', path: root }],
  ['Read', { file_path: 'agents/src/iris/evals.ts' }],
  ['Skill', { skill: 'iris-descoberta' }],
  ['StructuredOutput', {}],
];
const denied: [string, unknown][] = [
  ['Read', {}],
  ['Read', { file_path: join(base, 'fora.txt') }],
  ['Read', { file_path: '../fora.txt' }],
  ['Read', { file_path: join(base, 'repo-vizinho/x') }],
  ['Read', { file_path: '~/.ssh/id_rsa' }],
  ['Read', { file_path: 'atalho.txt' }],
  ['Read', { file_path: 'inocente.txt' }],
  ['Read', { file_path: '.env' }],
  ['Read', { file_path: 'agents/.env.local' }],
  ['Read', { file_path: '.ENV' }],
  ['Read', { file_path: '.git/config' }],
  ['Read', { file_path: 'agents/evals/iris/cases.json' }],
  ['Grep', { pattern: 'x', path: 'agents/evals' }],
  ['Read', { file_path: 'agents/.runs/a.json' }],
  ['Read', { file_path: 'agents/test/iris/records.test.ts' }],
  ['Glob', { pattern: '/etc/*' }],
  ['Glob', { pattern: 'src/../../*' }],
  ['Glob', { pattern: '*', path: base }],
  ['Grep', { pattern: 'x', glob: '.env*' }],
  ['Grep', { pattern: 'x', path: '.env' }],
  ['Skill', { skill: 'security-audit' }],
  ['Bash', { command: 'ls' }],
  ['Write', { file_path: 'src/a.ts' }],
  ['Read', { file_path: 1 }],
  ['mcp__x__y', {}],
  ['constructor', {}],
];

for (const [tool, input] of allowed) {
  test(`libera ${tool} ${JSON.stringify(input).replace(base, '')}`, () =>
    assert.equal(denyReason(root, tool, input, skills), null));
}
for (const [tool, input] of denied) {
  test(`nega ${tool} ${JSON.stringify(input).replace(base, '')}`, () =>
    assert.notEqual(denyReason(root, tool, input, skills), null));
}
