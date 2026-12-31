import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';
import { localDay } from '../core/dates.ts';
import type { Idea } from './schema.ts';

export const VERDICTS = ['accepted', 'rejected', 'postponed'] as const;

export const decisionSchema = z.object({
  id: z.string(),
  date: z.iso.date(),
  title: z.string(),
  proposal: z.string(),
  verdict: z.enum(VERDICTS),
  reason: z.string().trim().min(1).max(500, 'O motivo passa de 500 caracteres'),
});
const fileSchema = z.array(decisionSchema);

export type Decision = z.infer<typeof decisionSchema>;
export type Verdict = Decision['verdict'];

export function loadDecisions(file: string): Decision[] {
  return existsSync(file) ? fileSchema.parse(JSON.parse(readFileSync(file, 'utf8'))) : [];
}

/** Uma decisão nova sobre a mesma ideia substitui a anterior; o histórico fica no git. */
export function recordDecision(
  file: string,
  input: { id: string; idea: Idea; verdict: Verdict; reason: string; now: Date },
): Decision {
  const decision = decisionSchema.parse({
    id: input.id,
    date: localDay(input.now),
    title: input.idea.title,
    proposal: input.idea.proposal,
    verdict: input.verdict,
    reason: input.reason,
  });
  const others = loadDecisions(file).filter((item) => item.id !== input.id);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify([...others, decision], null, 2)}\n`);
  return decision;
}

/** Quantas decisões recentes vão com a proposta inteira. */
const FULL_DECISIONS = 10;

/**
 * Uma linha só, sem `<`: título e proposta foram escritos pelo modelo e voltam no pedido seguinte,
 * então não podem fechar o bloco das decisões nem parecer outra seção.
 */
const oneLine = (value: string) => value.replace(/\s+/g, ' ').replaceAll('<', '‹').trim();

/**
 * A memória da Iris: o que vai das decisões para o pedido. As mais antigas perdem a proposta, para
 * o pedido não crescer sem limite, mas nenhuma some: sem ela, uma ideia recusada voltaria.
 */
export function compileMemory(decisions: Decision[]): string {
  if (decisions.length === 0) return 'Nenhuma decisão registrada ainda.';
  const firstFull = decisions.length - FULL_DECISIONS;
  return decisions
    .map(({ verdict, date, title, proposal, reason }, index) => {
      const idea = index < firstFull ? title : `${title}: ${proposal}`;
      return `- [${verdict}, ${date}] ${oneLine(idea)} Motivo: ${oneLine(reason)}`;
    })
    .join('\n');
}
