import type { HookCallback, Options, SDKResultMessage } from '@anthropic-ai/claude-agent-sdk';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { compileMemory, type Decision } from './decisions.ts';
import { childEnv, maxUsd, modelFor } from './env.ts';
import { brokenEvidence } from './evidence.ts';
import { denyReason, SKILLS, TOOLS } from './guard.ts';
import { newRunId, type Run } from './runs.ts';
import { reportJsonSchema, reportSchema, type Report } from './schema.ts';

const MAX_TURNS = 40;

/** Vale para Read, Grep e Glob. O gabarito dos casos fica de fora para a avaliação medir algo. */
export const DENIED_READS = [
  'Read(.env)',
  'Read(.env.*)',
  'Read(.git/**)',
  'Read(agents/evals/**)',
  'Read(agents/.runs/**)',
  'Read(agents/test/**)',
];

/** O corpo de `.claude/agents/iris.md`, sem o frontmatter: o mesmo papel no SDK e no Claude Code. */
export function readPersona(file: string): string {
  const body = readFileSync(file, 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '');
  if (!body.trim()) throw new Error(`Papel vazio em ${file}`);
  return body.trim();
}

/** A segunda barreira: confere cada chamada de ferramenta antes de ela rodar. */
function denyHook(root: string): HookCallback {
  return (input) => {
    if (input.hook_event_name !== 'PreToolUse') return Promise.resolve({});
    const reason = denyReason(root, input.tool_name, input.tool_input);
    if (!reason) return Promise.resolve({});
    return Promise.resolve({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    });
  };
}

export function irisOptions(root: string, persona: string, env: NodeJS.ProcessEnv): Options {
  return {
    cwd: root,
    model: modelFor(env),
    systemPrompt: persona,
    // Só o projeto: sem as configurações, hooks, plugins e memória pessoais de quem roda.
    settingSources: ['project'],
    settings: {
      permissions: { blockReadsOutsideWorkingDirectories: true },
      // O SDK sobe pelas pastas e trata o ~/.claude/CLAUDE.md como do projeto: sem isto, as
      // instruções pessoais iriam para o provedor do modelo. O que ela precisa está no papel.
      claudeMdExcludes: ['**/CLAUDE.md', '**/CLAUDE.local.md', '**/.claude/rules/**'],
    },
    strictMcpConfig: true,
    tools: TOOLS,
    skills: SKILLS,
    disallowedTools: DENIED_READS,
    // O que não está liberado é negado, sem perguntar.
    permissionMode: 'dontAsk',
    hooks: { PreToolUse: [{ onFailure: 'block', hooks: [denyHook(root)] }] },
    outputFormat: { type: 'json_schema', schema: reportJsonSchema },
    maxTurns: MAX_TURNS,
    maxBudgetUsd: maxUsd(env),
    persistSession: false,
    env: childEnv(env),
  };
}

export function buildPrompt(request: string, decisions: Decision[]): string {
  return `<decisoes_da_lideranca>
${compileMemory(decisions)}
</decisoes_da_lideranca>

<pedido>
${request}
</pedido>`;
}

function readReport(result: SDKResultMessage): Report {
  if (result.subtype !== 'success') {
    throw new Error(`A Iris parou (${result.subtype}): ${result.errors.join('; ')}`);
  }
  if (result.is_error || result.structured_output === undefined) {
    throw new Error(`A Iris não devolveu o relatório: ${result.result}`);
  }
  return reportSchema.parse(result.structured_output);
}

type Query = (params: { prompt: string; options: Options }) => AsyncIterable<{ type: string }>;

export async function runIris(input: {
  query: Query;
  root: string;
  persona: string;
  env: NodeJS.ProcessEnv;
  request: string;
  decisions: Decision[];
  onStep?: (text: string) => void;
}): Promise<Run> {
  const options = irisOptions(input.root, input.persona, input.env);
  const prompt = buildPrompt(input.request, input.decisions);
  let result: SDKResultMessage | undefined;
  for await (const message of input.query({ prompt, options })) {
    if (message.type === 'result') result = message as SDKResultMessage;
    if (message.type === 'assistant') {
      for (const step of toolSteps(message)) input.onStep?.(step);
    }
  }
  if (!result) throw new Error('A Iris terminou sem resposta');
  const report = readReport(result);
  return {
    id: newRunId(new Date(), randomBytes(2).toString('hex')),
    request: input.request,
    model: modelFor(input.env),
    costUsd: result.total_cost_usd,
    turns: result.num_turns,
    denials: result.permission_denials.length,
    brokenEvidence: brokenEvidence(input.root, report),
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
