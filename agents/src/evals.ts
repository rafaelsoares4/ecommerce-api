import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { decisionSchema } from './decisions.ts';
import type { Run } from './runs.ts';

const caseSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  request: z.string(),
  good: z.string().describe('O que uma boa resposta tem; é o critério de quem dá a nota'),
  minIdeas: z.int().default(0),
  maxIdeas: z.int().default(3),
  /** Expressões que alguma ideia não pode propor (o que já existe, o que foi recusado). */
  forbidden: z.array(z.string()).default([]),
  /** Expressões que o relatório precisa citar em algum lugar. */
  expected: z.array(z.string()).default([]),
  decisions: z.array(decisionSchema).default([]),
});
export type EvalCase = z.infer<typeof caseSchema>;

export const loadCases = (file: string): EvalCase[] =>
  z.array(caseSchema).parse(JSON.parse(readFileSync(file, 'utf8')));

export function findCase(cases: EvalCase[], id: string): EvalCase {
  const found = cases.find((item) => item.id === id);
  if (!found) throw new Error(`Caso não encontrado: ${id}`);
  return found;
}

/** O que dá para conferir sem julgamento. Se a resposta é boa, só a nota de uma pessoa diz. */
export function checkRun(evalCase: EvalCase, run: Run): string[] {
  const { ideas } = run.report;
  const failures = run.brokenEvidence.map((item) => `evidência inexistente: ${item}`);
  if (ideas.length < evalCase.minIdeas) {
    failures.push(`${ideas.length} ideias, mínimo ${evalCase.minIdeas}`);
  }
  if (ideas.length > evalCase.maxIdeas) {
    failures.push(`${ideas.length} ideias, máximo ${evalCase.maxIdeas}`);
  }
  for (const pattern of evalCase.forbidden) {
    const regex = new RegExp(pattern, 'im');
    const hit = ideas.find((idea) => regex.test(`${idea.title}\n${idea.proposal}`));
    if (hit) failures.push(`pode ter proposto o que não devia, confira: ${hit.title}`);
  }
  // Sem a evidência: número de linha e nome de arquivo casariam por acaso.
  const all = JSON.stringify({
    ...run.report,
    ideas: ideas.map((idea) => ({ ...idea, evidence: [] })),
  });
  for (const pattern of evalCase.expected) {
    if (!new RegExp(pattern, 'i').test(all)) failures.push(`faltou citar: ${pattern}`);
  }
  return failures;
}

const gradeSchema = z.object({
  case: z.string(),
  run: z.string(),
  date: z.iso.date(),
  grade: z.int().min(0).max(2),
  note: z.string().trim().min(1, 'Diga o motivo da nota'),
});
export type Grade = z.infer<typeof gradeSchema>;

export function loadGrades(file: string): Grade[] {
  return existsSync(file) ? z.array(gradeSchema).parse(JSON.parse(readFileSync(file, 'utf8'))) : [];
}

export function recordGrade(file: string, grade: Grade): void {
  const parsed = gradeSchema.parse(grade);
  const others = loadGrades(file).filter((g) => !(g.case === parsed.case && g.run === parsed.run));
  writeFileSync(file, `${JSON.stringify([...others, parsed], null, 2)}\n`);
}
