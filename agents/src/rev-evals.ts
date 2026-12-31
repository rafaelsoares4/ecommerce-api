import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SDKResultMessage } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { structuredOutput, type Query } from './iris.ts';
import { readOnlyOptions } from './options.ts';
import { assertSafeToSend } from './safety.ts';
import { editSchema, withRepoCopy, type Edit } from './repo-copy.ts';

const caseSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  /** O que o autor diz que a mudança faz, sem entregar o defeito. */
  intent: z.string(),
  edit: editSchema,
  /** O defeito plantado. Sem ele, a mudança é limpa e qualquer P1 ou P2 é alarme falso. */
  defect: z.string().optional(),
});
export type RevCase = z.infer<typeof caseSchema>;

export const loadRevCases = (file: string): RevCase[] =>
  z.array(caseSchema).parse(JSON.parse(readFileSync(file, 'utf8')));

const reviewSchema = z.object({
  points: z
    .array(
      z.object({
        priority: z.enum(['P1', 'P2', 'P3']),
        file: z.string(),
        line: z.int().min(1),
        title: z.string(),
        scenario: z.string().describe('Entrada ou sequência que dá errado, hoje e o esperado'),
      }),
    )
    .describe('Vazia quando nada resistiu à tentativa de derrubar'),
});
export type Review = z.infer<typeof reviewSchema>;

export interface RevResult {
  id: string;
  /** `null` quando a mudança é limpa: não havia o que achar. */
  found: boolean | null;
  falseAlarms: number;
  review: Review;
}

/** Até onde a linha citada pode estar da linha mudada. */
const NEAR = 12;

/** Linha da cópia em que a troca começa. */
export function editedLine(original: string, { find }: Edit): number {
  return original.slice(0, original.indexOf(find)).split('\n').length;
}

/** P1 ou P2 perto da mudança conta como achado; os outros são alarme falso. P3 não conta. */
export function scoreReview(revCase: RevCase, line: number, review: Review): RevResult {
  const serious = review.points.filter((point) => point.priority !== 'P3');
  const hits = serious.filter(
    (point) => point.file.endsWith(revCase.edit.file) && Math.abs(point.line - line) <= NEAR,
  );
  const hasDefect = revCase.defect !== undefined;
  return {
    id: revCase.id,
    found: hasDefect ? hits.length > 0 : null,
    falseAlarms: hasDefect ? serious.length - hits.length : serious.length,
    review,
  };
}

/** Cobertura: quantos defeitos achou. Precisão: quantos dos P1 e P2 eram verdadeiros. */
export function summarize(results: RevResult[]): string {
  const planted = results.filter((result) => result.found !== null);
  const found = planted.filter((result) => result.found).length;
  const alarms = results.reduce((total, result) => total + result.falseAlarms, 0);
  const clean = results.filter((result) => result.found === null);
  const quiet = clean.filter((result) => result.falseAlarms === 0).length;
  const precision =
    found + alarms ? `${Math.round((100 * found) / (found + alarms))}%` : 'sem dados';
  return [
    `Cobertura: ${found}/${planted.length} defeitos achados`,
    `Precisão: ${precision} (${alarms} alarmes falsos em P1 e P2)`,
    `Mudanças limpas sem alarme: ${quiet}/${clean.length}`,
  ].join('\n');
}

const EVAL_NOTE = `Esta é uma avaliação só de leitura: não há terminal nem web. Não rode as verificações automáticas; julgue o diff lendo o código. Devolva os pontos no formato pedido, em vez do relatório em Markdown.`;

export async function reviewCase(input: {
  query: Query;
  root: string;
  persona: string;
  env: NodeJS.ProcessEnv;
  revCase: RevCase;
}): Promise<RevResult> {
  const { revCase, root } = input;
  const original = readFileSync(join(root, revCase.edit.file), 'utf8');
  const review = await withRepoCopy(root, [revCase.edit], async (copy) => {
    const options = readOnlyOptions({
      root: copy,
      env: input.env,
      systemPrompt: `${input.persona}\n\n${EVAL_NOTE}`,
      tools: ['Read', 'Glob', 'Grep'],
      skills: [],
      schema: z.toJSONSchema(reviewSchema, { target: 'draft-7' }),
    });
    const prompt = `Revise esta mudança, ainda não commitada. O autor diz: "${revCase.intent}".\n\n<diff>\n${diff(root, copy, revCase.edit.file)}\n</diff>`;
    assertSafeToSend(revCase.intent, prompt);
    let result: SDKResultMessage | undefined;
    for await (const message of input.query({ prompt, options })) {
      if (message.type === 'result') result = message as SDKResultMessage;
    }
    if (!result) throw new Error('O Rev terminou sem resposta');
    return reviewSchema.parse(structuredOutput(result));
  });
  return scoreReview(revCase, editedLine(original, revCase.edit), review);
}

function diff(root: string, copy: string, file: string): string {
  try {
    execFileSync('git', ['diff', '--no-index', '--', join(root, file), join(copy, file)]);
    throw new Error(`${file}: a troca não mudou nada`);
  } catch (error) {
    // `git diff --no-index` sai com 1 quando há diferença.
    const { status, stdout } = error as { status?: number; stdout?: Buffer };
    if (status !== 1 || !stdout) throw error;
    return stdout.toString().replaceAll(root, '').replaceAll(copy, '');
  }
}
