import { REPO_ROOT } from '../core/paths.ts';
import { readPersona } from '../core/runner.ts';
import { clean } from '../core/text.ts';
import { startTracing } from '../core/tracing.ts';
import { irisVersion, runIris } from './agent.ts';
import type { Decision } from './decisions.ts';
import * as paths from './paths.ts';
import { saveRun, type Run } from './runs.ts';

/** Uma pergunta à Iris, guardada em `agents/.runs`. `root` só muda nos casos de avaliação. */
export async function ask(input: {
  request: string;
  decisions: Decision[];
  root?: string;
}): Promise<Run> {
  const persona = readPersona(paths.PERSONA_FILE);
  const tracing = await startTracing(process.env, 'iris');
  try {
    const run = await runIris({
      query: tracing.query,
      root: input.root ?? REPO_ROOT,
      persona,
      version: irisVersion(persona),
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
