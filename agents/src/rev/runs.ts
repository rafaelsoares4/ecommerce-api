import { z } from 'zod';
import { runStore } from '../core/run-store.ts';
import { reviewSchema } from './evals.ts';

const storedSchema = z.object({
  id: z.string(),
  case: z.string(),
  model: z.string(),
  version: z.string(),
  costUsd: z.number(),
  /** `null` quando a mudança é limpa: não havia o que achar. */
  found: z.boolean().nullable(),
  falseAlarms: z.int(),
  toCheck: z.int().optional(),
  review: reviewSchema,
});

/**
 * As execuções antigas contavam como alarme falso o ponto longe do defeito, que hoje é a
 * conferir. Na mudança limpa não dá para separar, e o alarme fica.
 */
const runSchema = storedSchema.transform(({ toCheck, ...run }) => {
  if (toCheck !== undefined) return { ...run, toCheck };
  if (run.found === null) return { ...run, toCheck: 0 };
  return { ...run, falseAlarms: 0, toCheck: run.falseAlarms };
});
export type RevRun = z.infer<typeof runSchema>;

export const { save: saveRun, load: loadRun, list: listRuns } = runStore<RevRun>(runSchema);
