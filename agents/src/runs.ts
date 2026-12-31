import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { reportSchema, type Idea } from './schema.ts';

const runSchema = z.object({
  id: z.string(),
  request: z.string(),
  model: z.string(),
  costUsd: z.number(),
  turns: z.number(),
  denials: z.number(),
  brokenEvidence: z.array(z.string()),
  /** Execuções antigas não têm. */
  unsourced: z.array(z.string()).default([]),
  report: reportSchema,
});
export type Run = z.infer<typeof runSchema>;

const RUN_ID = /^\d{8}-\d{6}-[0-9a-f]{4}$/;

export function newRunId(now: Date, random: string): string {
  const digits = now.toISOString().replace(/\D/g, '');
  return `${digits.slice(0, 8)}-${digits.slice(8, 14)}-${random.slice(0, 4)}`;
}

export function saveRun(dir: string, run: Run): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${run.id}.json`), `${JSON.stringify(run, null, 2)}\n`);
}

export function loadRun(dir: string, id: string): Run {
  if (!RUN_ID.test(id)) throw new Error(`Execução inválida: ${id}`);
  const file = join(dir, `${id}.json`);
  if (!existsSync(file)) throw new Error(`Execução não encontrada: ${id}`);
  return runSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

/** Todas as execuções guardadas, da mais antiga para a mais nova. */
export function listRuns(dir: string): Run[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => RUN_ID.test(name.replace(/\.json$/, '')))
    .sort()
    .map((name) => loadRun(dir, name.replace(/\.json$/, '')));
}

/** `20261230-201500-ab12#2` → a segunda ideia dessa execução. */
export function findIdea(dir: string, ref: string): Idea {
  const [id = '', position = ''] = ref.split('#');
  const idea = /^\d+$/.test(position)
    ? loadRun(dir, id).report.ideas[Number(position) - 1]
    : undefined;
  if (!idea) throw new Error(`Ideia não encontrada: ${ref} (use <execução>#<número>)`);
  return idea;
}
