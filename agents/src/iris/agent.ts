import type { Options } from '@anthropic-ai/claude-agent-sdk';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { modelFor } from '../core/env.ts';
import { readOnlyOptions } from '../core/options.ts';
import { newRunId } from '../core/run-store.ts';
import { fingerprint, runAgent, type Query } from '../core/runner.ts';
import { compileMemory, type Decision } from './decisions.ts';
import { brokenEvidence } from './evidence.ts';
import { unsourcedClaims } from './facts.ts';
import { SKILLS_DIR } from './paths.ts';
import type { Run } from './runs.ts';
import { reportJsonSchema, reportSchema } from './schema.ts';

export const TOOLS = ['Read', 'Glob', 'Grep', 'Skill'];
export const SKILLS = ['iris-descoberta', 'iris-regras-de-negocio', 'iris-priorizacao'];

export const irisModel = (env: NodeJS.ProcessEnv) => modelFor(env, 'IRIS_MODEL');

/** Muda quando o papel, uma skill ou o formato da resposta muda. */
export const irisVersion = (persona: string): string =>
  fingerprint([
    persona,
    ...SKILLS.map((skill) => readFileSync(join(SKILLS_DIR, skill, 'SKILL.md'), 'utf8')),
    JSON.stringify(reportJsonSchema),
  ]);

export const irisOptions = (root: string, persona: string, env: NodeJS.ProcessEnv): Options =>
  readOnlyOptions({
    root,
    env,
    model: irisModel(env),
    systemPrompt: persona,
    tools: TOOLS,
    skills: SKILLS,
    schema: reportJsonSchema,
  });

export function buildPrompt(request: string, decisions: Decision[]): string {
  return `<decisoes_da_lideranca>
${compileMemory(decisions)}
</decisoes_da_lideranca>

<pedido>
${request}
</pedido>`;
}

export async function runIris(input: {
  query: Query;
  root: string;
  persona: string;
  version: string;
  env: NodeJS.ProcessEnv;
  request: string;
  decisions: Decision[];
  onStep?: (text: string) => void;
}): Promise<Run> {
  const { root, request } = input;
  const { output, result } = await runAgent({
    query: input.query,
    request,
    prompt: buildPrompt(request, input.decisions),
    options: irisOptions(root, input.persona, input.env),
    onStep: input.onStep,
  });
  const report = reportSchema.parse(output);
  return {
    id: newRunId(),
    request,
    model: irisModel(input.env),
    version: input.version,
    costUsd: result.total_cost_usd,
    turns: result.num_turns,
    denials: result.permission_denials.length,
    brokenEvidence: brokenEvidence(root, report),
    unsourced: unsourcedClaims(report),
    report,
  };
}
