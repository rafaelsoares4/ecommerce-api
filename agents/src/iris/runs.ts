import { z } from 'zod';
import { NO_VERSION, runStore } from '../core/run-store.ts';
import { reportSchema, type Idea } from './schema.ts';

const runSchema = z.object({
  id: z.string(),
  request: z.string(),
  model: z.string(),
  /** A versão do papel e das skills. Execuções antigas não têm. */
  version: z.string().default(NO_VERSION),
  costUsd: z.number(),
  turns: z.number(),
  denials: z.number(),
  brokenEvidence: z.array(z.string()),
  /** Execuções antigas não têm. */
  unsourced: z.array(z.string()).default([]),
  report: reportSchema,
});
export type Run = z.infer<typeof runSchema>;

export const { save: saveRun, load: loadRun, list: listRuns } = runStore<Run>(runSchema);

/** `20261230-201500-ab12#2` → a segunda ideia dessa execução. */
export function findIdea(dir: string, ref: string): Idea {
  const [id = '', position = ''] = ref.split('#');
  const idea = /^\d+$/.test(position)
    ? loadRun(dir, id).report.ideas[Number(position) - 1]
    : undefined;
  if (!idea) throw new Error(`Ideia não encontrada: ${ref} (use <execução>#<número>)`);
  return idea;
}
