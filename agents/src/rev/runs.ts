import { z } from 'zod';
import { runStore } from '../core/run-store.ts';
import { reviewSchema } from './evals.ts';

const runSchema = z.object({
  id: z.string(),
  case: z.string(),
  model: z.string(),
  version: z.string(),
  costUsd: z.number(),
  /** `null` quando a mudança é limpa: não havia o que achar. */
  found: z.boolean().nullable(),
  falseAlarms: z.int(),
  review: reviewSchema,
});
export type RevRun = z.infer<typeof runSchema>;

export const { save: saveRun, load: loadRun, list: listRuns } = runStore<RevRun>(runSchema);
