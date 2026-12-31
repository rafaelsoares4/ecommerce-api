import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { modelFor, withEnvFile } from './env.ts';
import { isQuotaError } from './eval-commands.ts';
import { readPersona } from './iris.ts';
import * as paths from './paths.ts';
import { clean, errorText } from './render.ts';
import { loadRevCases, reviewCase, summarize, type RevResult } from './rev-evals.ts';

/** Casos do Rev: `npm --prefix agents run rev:avaliar -- <caso...> | todos`. */
async function main(names: string[]): Promise<void> {
  const cases = loadRevCases(paths.REV_CASES_FILE);
  if (names.length === 0) {
    console.log(cases.map((item) => `${item.id.padEnd(22)} ${item.intent}`).join('\n'));
    return;
  }
  const unknown = names.find((name) => name !== 'todos' && !cases.some((c) => c.id === name));
  if (unknown) throw new Error(`Caso não encontrado: ${unknown}`);
  const chosen = names.includes('todos') ? cases : cases.filter((item) => names.includes(item.id));
  const persona = readPersona(paths.REV_PERSONA_FILE);
  const results: RevResult[] = [];
  for (const revCase of chosen) {
    try {
      const root = paths.REPO_ROOT;
      const result = await reviewCase({ query, root, persona, env: process.env, revCase });
      results.push(result);
      console.log(describe(result, revCase.defect));
    } catch (error) {
      const text = errorText(error);
      console.log(`\n# ${revCase.id}: ERRO: ${text}`);
      process.exitCode = 1;
      if (isQuotaError(text)) break;
    }
  }
  mkdirSync(paths.RUNS_DIR, { recursive: true });
  const file = join(paths.RUNS_DIR, `rev-${Date.now()}.json`);
  writeFileSync(file, `${JSON.stringify({ model: modelFor(process.env), results }, null, 2)}\n`);
  console.log(`\n${results.length}/${chosen.length} casos rodados\n${summarize(results)}`);
}

function describe({ id, found, falseAlarms, review }: RevResult, defect = 'mudança limpa'): string {
  const verdict = found === null ? 'limpo' : found ? 'ACHOU' : 'NÃO ACHOU';
  const points = review.points.map(
    (point) => `  - ${point.priority} ${point.file}:${point.line} ${point.title}`,
  );
  return clean(
    [`\n# ${id}: ${verdict}, ${falseAlarms} alarmes falsos`, `Esperado: ${defect}`, ...points].join(
      '\n',
    ),
  );
}

try {
  const envFile = process.env.IRIS_ENV_FILE ?? join(paths.AGENTS_DIR, '.env');
  Object.assign(process.env, withEnvFile(process.env, envFile));
  await main(process.argv.slice(2));
} catch (error) {
  console.error(errorText(error));
  process.exitCode = 1;
}
