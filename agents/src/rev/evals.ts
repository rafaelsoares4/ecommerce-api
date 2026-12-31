import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { modelFor } from '../core/env.ts';
import { readOnlyOptions } from '../core/options.ts';
import { fingerprint, runAgent, type Query } from '../core/runner.ts';
import { caseId, loadCaseFile } from '../evals/cases.ts';
import { editSchema, withRepoCopy } from '../evals/repo-copy.ts';

/** Sem `REV_MODEL`, o mesmo da Iris: um provedor só já basta para começar. */
export const revModel = (env: NodeJS.ProcessEnv) => modelFor(env, 'REV_MODEL', 'IRIS_MODEL');

const caseSchema = z.object({
  id: caseId,
  /** O que o autor diz que a mudança faz, sem entregar o defeito. */
  intent: z.string(),
  edits: z.array(editSchema).min(1),
  /** O defeito plantado. Sem ele, a mudança é limpa. */
  defect: z.string().optional(),
  /** Trechos fora da mudança em que o defeito também aparece: citar um deles é achar. */
  alsoAt: z.array(editSchema.pick({ file: true, find: true })).default([]),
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
  /** P1 ou P2 em cima de uma mudança limpa. */
  falseAlarms: number;
  /** P1 ou P2 longe do que o caso mede. Pode ser verdadeiro: só uma pessoa sabe dizer. */
  toCheck: number;
}

/** Achou o defeito, se havia, e não acusou uma mudança limpa. */
export const passed = ({ found, falseAlarms }: Score) => found !== false && falseAlarms === 0;

/** Até onde a linha citada pode estar do trecho. */
const NEAR = 12;

/** Linhas de um arquivo em que um ponto conta para o caso. */
export interface Spot {
  file: string;
  from: number;
  to: number;
}

function spot(original: string, file: string, find: string, text: string): Spot {
  const at = original.indexOf(find);
  if (at < 0) throw new Error(`${file}: o trecho não existe`);
  const from = original.slice(0, at).split('\n').length;
  return { file, from: from - NEAR, to: from + text.split('\n').length - 1 + NEAR };
}

/** Os trechos mudados e os outros em que o defeito aparece, com a folga. */
export const spotsOf = (
  { edits, alsoAt }: Pick<RevCase, 'edits' | 'alsoAt'>,
  read: (file: string) => string,
): Spot[] => [
  ...edits.map(({ file, find, replace }) => spot(read(file), file, find, replace)),
  ...alsoAt.map(({ file, find }) => spot(read(file), file, find, find)),
];

/**
 * P1 ou P2 num trecho do caso é achado ou, na mudança limpa, alarme falso. Fora deles fica para
 * uma pessoa conferir. P3 não conta. Só a posição é comparada: o motivo se lê na execução.
 */
export function scoreReview(hasDefect: boolean, spots: Spot[], review: Review): Score {
  const serious = review.points.filter((point) => point.priority !== 'P3');
  const hits = serious.filter(({ file, line }) =>
    spots.some((s) => file.endsWith(s.file) && line >= s.from && line <= s.to),
  ).length;
  return {
    found: hasDefect ? hits > 0 : null,
    falseAlarms: hasDefect ? 0 : hits,
    toCheck: serious.length - hits,
  };
}

export function summarize(results: Score[]): string {
  const planted = results.filter((result) => result.found !== null);
  const found = planted.filter((result) => result.found).length;
  const clean = results.filter((result) => result.found === null);
  const quiet = clean.filter((result) => result.falseAlarms === 0).length;
  const toCheck = results.reduce((total, result) => total + result.toCheck, 0);
  return [
    `Cobertura: ${found}/${planted.length} defeitos achados`,
    `Mudanças limpas sem alarme falso: ${quiet}/${clean.length}`,
    `Outros P1 e P2, a conferir: ${toCheck}`,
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
  const spots = spotsOf(revCase, (file) => readFileSync(join(root, file), 'utf8'));
  const files = [...new Set(revCase.edits.map((edit) => edit.file))];
  const { review, costUsd } = await withRepoCopy(root, revCase.edits, async (copy) => {
    const changes = files.map((file) => diff(root, copy, file)).join('');
    const options = readOnlyOptions({
      root: copy,
      env: input.env,
      model: revModel(input.env),
      systemPrompt: `${input.persona}\n\n${EVAL_NOTE}`,
      tools: ['Read', 'Glob', 'Grep'],
      skills: [],
      schema: reviewJsonSchema,
    });
    const prompt = `Revise esta mudança, ainda não commitada. O autor diz: "${revCase.intent}".\n\n<diff>\n${changes}\n</diff>`;
    const { output, result } = await runAgent({
      query: input.query,
      request: revCase.intent,
      prompt,
      options,
    });
    return { review: reviewSchema.parse(output), costUsd: result.total_cost_usd };
  });
  return { ...scoreReview(revCase.defect !== undefined, spots, review), review, costUsd };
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
