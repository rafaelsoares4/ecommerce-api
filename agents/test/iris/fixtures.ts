import type { Report } from '../../src/iris/schema.ts';
import type { Run } from '../../src/iris/runs.ts';

export function report(overrides: Partial<Report['ideas'][number]> = {}): Report {
  return {
    answer: 'Sim.',
    ideas: [
      {
        title: 'Aviso de envio',
        kind: 'feature',
        problem: 'O cliente não sabe que o pedido saiu.',
        evidence: [{ file: 'a.md', line: 2, shows: 'não há aviso' }],
        assumptions: [],
        proposal: 'Avisar por email.',
        rules: [],
        smallestVersion: 'Um email no envio.',
        effort: 'S',
        risks: { value: 'v', usability: 'u', feasibility: 'f', viability: 'n' },
        metric: 'Menos perguntas.',
        confidence: 'medium',
        ...overrides,
      },
    ],
    questions: [],
  };
}

export const run = (overrides: Partial<Run> = {}): Run => ({
  id: '20261230-201500-ab12',
  request: 'pedido',
  model: 'modelo',
  version: 'v1',
  costUsd: 0.1,
  turns: 3,
  denials: 0,
  brokenEvidence: [],
  unsourced: [],
  report: report(),
  ...overrides,
});
