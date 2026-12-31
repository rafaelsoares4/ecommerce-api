import { clean } from '../core/text.ts';
import type { Decision } from './decisions.ts';
import type { Run } from './runs.ts';

const KIND = { feature: 'feature', addition: 'pequena adição', rule: 'regra de negócio' };
const CONFIDENCE = { low: 'baixa', medium: 'média', high: 'alta' };
const VERDICT = { accepted: 'aceita', rejected: 'recusada', postponed: 'adiada' };

export const renderDecision = (decision: Decision) =>
  clean(
    `Registrado em docs/product/decisions.json: ${decision.title} (${VERDICT[decision.verdict]})`,
  );

export function renderRun(run: Run, { forEval = false } = {}): string {
  const out: string[] = [run.report.answer, ''];
  run.report.ideas.forEach((idea, index) => {
    out.push(
      `## ${index + 1}. ${idea.title}`,
      `${KIND[idea.kind]} · esforço ${idea.effort} · confiança ${CONFIDENCE[idea.confidence]} · ${run.id}#${index + 1}`,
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
    `Execução ${run.id} · ${run.model} · versão ${run.version} · ${run.turns} turnos · custo estimado US$ ${run.costUsd.toFixed(2)}`,
  );
  if (run.report.ideas.length && !forEval) {
    out.push(
      `Para decidir: npm run iris -- decide ${run.id}#1 accepted|rejected|postponed "motivo"`,
    );
  }
  return clean(out.join('\n'));
}
