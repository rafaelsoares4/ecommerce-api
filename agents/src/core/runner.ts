import type { Options, SDKResultMessage, SDKResultSuccess } from '@anthropic-ai/claude-agent-sdk';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { assertSafeToSend } from './safety.ts';

export type Query = (params: {
  prompt: string;
  options: Options;
}) => AsyncIterable<{ type: string }>;

/** O corpo de `.claude/agents/<nome>.md`, sem o frontmatter: o mesmo papel no SDK e no Claude Code. */
export function readPersona(file: string): string {
  const body = readFileSync(file, 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '');
  if (!body.trim()) throw new Error(`Papel vazio em ${file}`);
  return body.trim();
}

/** Marca curta do que define o agente. Se algum texto muda, a avaliação antiga não vale mais. */
export const fingerprint = (texts: string[]): string =>
  createHash('sha256').update(JSON.stringify(texts)).digest('hex').slice(0, 8);

/** Uma chamada ao agente, até a resposta estruturada, ainda sem validar. */
export async function runAgent(input: {
  query: Query;
  /** O pedido de quem usa; o prompt é ele mais o que o código acrescenta. */
  request: string;
  prompt: string;
  options: Options;
  onStep?: (text: string) => void;
}): Promise<{ output: unknown; result: SDKResultSuccess }> {
  const { prompt, options } = input;
  assertSafeToSend(input.request, prompt);
  let result: SDKResultMessage | undefined;
  for await (const message of input.query({ prompt, options })) {
    if (message.type === 'result') result = message as SDKResultMessage;
    if (message.type === 'assistant') {
      for (const step of toolSteps(message)) input.onStep?.(step);
    }
  }
  if (!result) throw new Error('O agente terminou sem resposta');
  if (result.subtype !== 'success') {
    throw new Error(`O agente parou (${result.subtype}): ${result.errors.join('; ')}`);
  }
  if (result.is_error || result.structured_output === undefined) {
    throw new Error(`O agente não devolveu o relatório: ${result.result}`);
  }
  return { output: result.structured_output, result };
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
