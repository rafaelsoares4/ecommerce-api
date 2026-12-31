import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { modelFor } from '../core/env.ts';
import { readOnlyOptions } from '../core/options.ts';
import { fingerprint, runAgent, type Query } from '../core/runner.ts';
import { caseId, loadCaseFile } from '../evals/cases.ts';
import { editSchema, withRepoCopy, type Edit } from '../evals/repo-copy.ts';

/** Sem `REV_MODEL`, o mesmo da Iris: um provedor só já basta para começar. */
export const revModel = (env: NodeJS.ProcessEnv) => modelFor(env, 'REV_MODEL', 'IRIS_MODEL');

const caseSchema = z.object({
  id: caseId,
  /** O que o autor diz que a mudança faz, sem entregar o defeito. */
  intent: z.string(),
  edit: editSchema,
  /** O defeito plantado. Sem ele, a mudança é limpa e qualquer P1 ou P2 é alarme falso. */
  defect: z.string().optional(),
});
export type RevCase = z.infer<typeof caseSchema>;

export const loadRevCases = (file: string): RevCase[] => loadCaseFile(caseSchema, file);

export const reviewSchema = z.object({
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

export interface Score {
  /** `null` quando a mudança é limpa: não havia o que achar. */
  found: boolean | null;
  falseAlarms: number;
}

/** Achou o defeito, se havia, e não acusou nada além dele. */
export const passed = ({ found, falseAlarms }: Score) => found !== false && falseAlarms === 0;

/** Até onde a linha citada pode estar da linha mudada. */
const NEAR = 12;

/** Linha da cópia em que a troca começa. */
export function editedLine(original: string, { find }: Edit): number {
  return original.slice(0, original.indexOf(find)).split('\n').length;
}

/** P1 ou P2 perto da mudança conta como achado; os outros são alarme falso. P3 não conta. */
export function scoreReview(revCase: RevCase, line: number, review: Review): Score {
  const serious = review.points.filter((point) => point.priority !== 'P3');
  const hits = serious.filter(
    (point) => point.file.endsWith(revCase.edit.file) && Math.abs(point.line - line) <= NEAR,
  );
  const hasDefect = revCase.defect !== undefined;
  return {
    found: hasDefect ? hits.length > 0 : null,
    falseAlarms: hasDefect ? serious.length - hits.length : serious.length,
  };
}

/** Cobertura: quantos defeitos achou. Precisão: quantos dos P1 e P2 eram verdadeiros. */
export function summarize(results: Score[]): string {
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

/** Uma linha por caso, só com as execuções deste modelo e desta versão. */
export const scoreboard = (cases: RevCase[], runs: (Score & { case: string })[]): string[] =>
  cases.map(({ id }) => {
    const own = runs.filter((run) => run.case === id);
    const text = own.length ? `${own.filter(passed).length}/${own.length} passaram` : 'não rodou';
    return `${id.padEnd(28)} ${text}`;
  });

const EVAL_NOTE = `Esta é uma avaliação só de leitura: não há terminal nem web. Não rode as verificações automáticas; julgue o diff lendo o código. Devolva os pontos no formato pedido, em vez do relatório em Markdown.`;

const reviewJsonSchema = z.toJSONSchema(reviewSchema, { target: 'draft-7' });

/** Muda quando o papel ou o formato da resposta muda. */
export const revVersion = (persona: string): string =>
  fingerprint([persona, EVAL_NOTE, JSON.stringify(reviewJsonSchema)]);

export async function reviewCase(input: {
  query: Query;
  root: string;
  persona: string;
  env: NodeJS.ProcessEnv;
  revCase: RevCase;
}): Promise<Score & { review: Review; costUsd: number }> {
  const { revCase, root } = input;
  const original = readFileSync(join(root, revCase.edit.file), 'utf8');
  const { review, costUsd } = await withRepoCopy(root, [revCase.edit], async (copy) => {
    const options = readOnlyOptions({
      root: copy,
      env: input.env,
      model: revModel(input.env),
      systemPrompt: `${input.persona}\n\n${EVAL_NOTE}`,
      tools: ['Read', 'Glob', 'Grep'],
      skills: [],
      schema: reviewJsonSchema,
    });
    const prompt = `Revise esta mudança, ainda não commitada. O autor diz: "${revCase.intent}".\n\n<diff>\n${diff(root, copy, revCase.edit.file)}\n</diff>`;
    const { output, result } = await runAgent({
      query: input.query,
      request: revCase.intent,
      prompt,
      options,
    });
    return { review: reviewSchema.parse(output), costUsd: result.total_cost_usd };
  });
  return { ...scoreReview(revCase, editedLine(original, revCase.edit), review), review, costUsd };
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
