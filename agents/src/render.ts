import { ZodError } from 'zod';
import type { Decision } from './decisions.ts';
import type { Run } from './runs.ts';

const KIND = { feature: 'feature', adicao: 'pequena adição', regra: 'regra de negócio' };

/** Tira caracteres de controle: o texto vem do modelo e vai para o terminal. */
export const clean = (value: string) =>
  // eslint-disable-next-line no-control-regex
  value.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '');

/** O erro pode trazer texto do modelo; o do Zod viria como JSON. */
export function errorText(error: unknown): string {
  if (error instanceof ZodError) {
    return clean(
      error.issues.map((issue) => `${issue.message} (${issue.path.join('.')})`).join('; '),
    );
  }
  return clean(error instanceof Error ? error.message : String(error));
}

export const renderDecision = (decision: Decision) =>
  clean(`Registrado em docs/product/decisions.json: ${decision.title} (${decision.verdict})`);

export function renderRun(run: Run, { forEval = false } = {}): string {
  const out: string[] = [run.report.answer, ''];
  run.report.ideas.forEach((idea, index) => {
    out.push(
      `## ${index + 1}. ${idea.title}`,
      `${KIND[idea.kind]} · esforço ${idea.effort} · confiança ${idea.confidence} · ${run.id}#${index + 1}`,
      '',
      `Problema: ${idea.problem}`,
      'Evidência:',
      ...idea.evidence.map((item) => `  - ${item.file}:${item.line}: ${item.shows}`),
      `Proposta: ${idea.proposal}`,
      ...(idea.rules.length ? ['Regras:', ...idea.rules.map((rule) => `  - ${rule}`)] : []),
      `Menor versão: ${idea.smallestVersion}`,
      'Riscos:',
      `  - valor: ${idea.risks.value}`,
      `  - uso: ${idea.risks.usability}`,
      `  - técnico: ${idea.risks.feasibility}`,
      `  - negócio: ${idea.risks.viability}`,
      `Como medir: ${idea.metric}`,
      ...(idea.assumptions.length
        ? ['Suposições:', ...idea.assumptions.map((item) => `  - ${item}`)]
        : []),
      '',
    );
  });
  if (run.report.questions.length) {
    out.push('Perguntas para você:', ...run.report.questions.map((item) => `  - ${item}`), '');
  }
  if (run.brokenEvidence.length) {
    out.push(
      'ATENÇÃO: evidências que não existem no repositório:',
      ...run.brokenEvidence.map((item) => `  - ${item}`),
      '',
    );
  }
  if (run.unsourced.length) {
    out.push(
      'CONFIRA: fatos do código afirmados sem dizer o arquivo:',
      ...run.unsourced.map((item) => `  - ${item.replace(/\s+/g, ' ')}`),
      '',
    );
  }
  out.push(
    `Execução ${run.id} · ${run.model} · ${run.turns} turnos · custo estimado US$ ${run.costUsd.toFixed(2)}`,
  );
  if (run.report.ideas.length && !forEval) {
    out.push(`Para decidir: npm run iris -- decidir ${run.id}#1 aceita|recusada|adiada "motivo"`);
  }
  return clean(out.join('\n'));
}
