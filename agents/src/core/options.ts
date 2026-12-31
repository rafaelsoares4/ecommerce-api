import type { HookCallback, Options } from '@anthropic-ai/claude-agent-sdk';
import { childEnv, maxUsd } from './env.ts';
import { denyReason } from './read-guard.ts';
import { redactDeep } from './safety.ts';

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

/** A segunda barreira: confere cada chamada de ferramenta antes de ela rodar. */
function denyHook(root: string, skills: string[]): HookCallback {
  return (input) => {
    if (input.hook_event_name !== 'PreToolUse') return Promise.resolve({});
    const reason = denyReason(root, input.tool_name, input.tool_input, skills);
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

/**
 * Tira segredos do que a ferramenta leu, antes de o texto ir para o provedor do modelo. Aqui o
 * `onFailure: 'block'` não serve: testado no SDK 0.3.358, o conteúdo segue mesmo com o hook
 * quebrado. Por isso a falha para a execução.
 */
export const redactHook =
  (filter = redactDeep): HookCallback =>
  (input) => {
    if (input.hook_event_name !== 'PostToolUse') return Promise.resolve({});
    try {
      const updatedToolOutput = filter(input.tool_response);
      if (JSON.stringify(updatedToolOutput) === JSON.stringify(input.tool_response)) {
        return Promise.resolve({});
      }
      return Promise.resolve({
        hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput },
      });
    } catch {
      return Promise.resolve({ continue: false, stopReason: 'O filtro de segredos falhou' });
    }
  };

/** Um agente que só lê o repositório e devolve um JSON: a Iris e o Rev nos casos de avaliação. */
export function readOnlyOptions(input: {
  root: string;
  env: NodeJS.ProcessEnv;
  model: string;
  systemPrompt: string;
  tools: string[];
  skills: string[];
  schema: Record<string, unknown>;
}): Options {
  return {
    cwd: input.root,
    model: input.model,
    systemPrompt: input.systemPrompt,
    // Só o projeto: sem as configurações, hooks, plugins e memória pessoais de quem roda.
    settingSources: ['project'],
    settings: {
      permissions: { blockReadsOutsideWorkingDirectories: true },
      // O SDK sobe pelas pastas e trata o ~/.claude/CLAUDE.md como do projeto: sem isto, as
      // instruções pessoais iriam para o provedor do modelo. O que o agente precisa está no papel.
      claudeMdExcludes: ['**/CLAUDE.md', '**/CLAUDE.local.md', '**/.claude/rules/**'],
    },
    strictMcpConfig: true,
    tools: input.tools,
    skills: input.skills,
    disallowedTools: DENIED_READS,
    // O que não está liberado é negado, sem perguntar.
    permissionMode: 'dontAsk',
    hooks: {
      PreToolUse: [{ onFailure: 'block', hooks: [denyHook(input.root, input.skills)] }],
      PostToolUse: [{ hooks: [redactHook()] }],
    },
    outputFormat: { type: 'json_schema', schema: input.schema },
    maxTurns: MAX_TURNS,
    maxBudgetUsd: maxUsd(input.env),
    persistSession: false,
    env: childEnv(input.env),
  };
}
