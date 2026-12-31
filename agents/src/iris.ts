import type { Options, SDKResultMessage } from '@anthropic-ai/claude-agent-sdk';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { compileMemory, type Decision } from './decisions.ts';
import { modelFor } from './env.ts';
import { brokenEvidence } from './evidence.ts';
import { unsourcedClaims } from './facts.ts';
import { SKILLS, TOOLS } from './guard.ts';
import { readOnlyOptions } from './options.ts';
import { assertSafeToSend } from './safety.ts';
import { newRunId, type Run } from './runs.ts';
import { reportJsonSchema, reportSchema } from './schema.ts';

/** O corpo de `.claude/agents/iris.md`, sem o frontmatter: o mesmo papel no SDK e no Claude Code. */
export function readPersona(file: string): string {
  const body = readFileSync(file, 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '');
  if (!body.trim()) throw new Error(`Papel vazio em ${file}`);
  return body.trim();
}

export const irisOptions = (root: string, persona: string, env: NodeJS.ProcessEnv): Options =>
  readOnlyOptions({
    root,
    env,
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

/** A resposta estruturada, ainda sem validar. */
export function structuredOutput(result: SDKResultMessage): unknown {
  if (result.subtype !== 'success') {
    throw new Error(`O agente parou (${result.subtype}): ${result.errors.join('; ')}`);
  }
  if (result.is_error || result.structured_output === undefined) {
    throw new Error(`O agente não devolveu o relatório: ${result.result}`);
  }
  return result.structured_output;
}

export type Query = (params: {
  prompt: string;
  options: Options;
}) => AsyncIterable<{ type: string }>;

export async function runIris(input: {
  query: Query;
  root: string;
  persona: string;
  env: NodeJS.ProcessEnv;
  request: string;
  decisions: Decision[];
  onStep?: (text: string) => void;
}): Promise<Run> {
  const prompt = buildPrompt(input.request, input.decisions);
  assertSafeToSend(input.request, prompt);
  const options = irisOptions(input.root, input.persona, input.env);
  let result: SDKResultMessage | undefined;
  for await (const message of input.query({ prompt, options })) {
    if (message.type === 'result') result = message as SDKResultMessage;
    if (message.type === 'assistant') {
      for (const step of toolSteps(message)) input.onStep?.(step);
    }
  }
  if (!result) throw new Error('A Iris terminou sem resposta');
  const report = reportSchema.parse(structuredOutput(result));
  return {
    id: newRunId(new Date(), randomBytes(2).toString('hex')),
    request: input.request,
    model: modelFor(input.env),
    costUsd: result.total_cost_usd,
    turns: result.num_turns,
    denials: result.permission_denials.length,
    brokenEvidence: brokenEvidence(input.root, report),
    unsourced: unsourcedClaims(report),
    report,
  };
}

function toolSteps(message: object): string[] {
  const { message: inner } = message as {
    message?: { content?: { type: string; name?: string; input?: Record<string, unknown> }[] };
  };
  return (inner?.content ?? [])
    .filter((block) => block.type === 'tool_use' && block.name !== 'StructuredOutput')
    .map((block) => {
      const args = block.input ?? {};
      const target = args.file_path ?? args.skill ?? args.pattern ?? '';
      return `${block.name} ${typeof target === 'string' ? target : ''}`.trim();
    });
}
