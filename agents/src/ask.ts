import type { Decision } from './decisions.ts';
import { readPersona, runIris } from './iris.ts';
import * as paths from './paths.ts';
import { clean } from './render.ts';
import { saveRun, type Run } from './runs.ts';
import { startTracing } from './tracing.ts';

/** Uma pergunta à Iris, guardada em `agents/.runs`. `root` só muda nos casos de avaliação. */
export async function ask(input: {
  request: string;
  decisions: Decision[];
  root?: string;
}): Promise<Run> {
  const tracing = await startTracing(process.env);
  try {
    const run = await runIris({
      query: tracing.query,
      root: input.root ?? paths.REPO_ROOT,
      persona: readPersona(paths.PERSONA_FILE),
      env: process.env,
      request: input.request,
      decisions: input.decisions,
      onStep: (step) => process.stderr.write(`  · ${clean(step)}\n`),
    });
    saveRun(paths.RUNS_DIR, run);
    return run;
  } finally {
    await tracing.stop();
  }
}
