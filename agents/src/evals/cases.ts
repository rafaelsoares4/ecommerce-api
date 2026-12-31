import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { clean, errorText } from '../core/text.ts';

export const caseId = z.string().regex(/^[a-z0-9-]+$/);

export const loadCaseFile = <T>(schema: z.ZodType<T>, file: string): T[] =>
  z.array(schema).parse(JSON.parse(readFileSync(file, 'utf8')));

export function findCase<T extends { id: string }>(cases: T[], id: string): T {
  const found = cases.find((item) => item.id === id);
  if (!found) throw new Error(`Caso não encontrado: ${id}`);
  return found;
}

/** A cota do provedor acabou: insistir só repetiria o erro em todos os casos. */
export const isQuotaError = (text: string) => /per-day|\b429\b|quota/i.test(text);

export function parseEvaluate(
  args: string[],
  defaultTimes: number,
): { names: string[]; times: number } {
  const at = args.indexOf('--vezes');
  if (at < 0) return { names: args, times: defaultTimes };
  const times = Number(args[at + 1]);
  if (!Number.isInteger(times) || times < 1 || times > 10) throw new Error('--vezes vai de 1 a 10');
  return { names: args.toSpliced(at, 2), times };
}

/** Quantas vezes falta rodar cada caso. `pendentes` desconta o que já rodou nesta versão. */
export function planCases<T extends { id: string }>(input: {
  names: string[];
  times: number;
  cases: T[];
  alreadyRun: (item: T) => number;
}): [T, number][] {
  const { names, times, cases } = input;
  if (names[0] === 'pendentes') {
    return cases
      .map((item): [T, number] => [item, times - input.alreadyRun(item)])
      .filter(([, missing]) => missing > 0);
  }
  const chosen = names[0] === 'todos' ? cases : names.map((name) => findCase(cases, name));
  return chosen.map((item) => [item, times]);
}

/**
 * Roda os casos um por vez, porque os provedores gratuitos limitam as chamadas por minuto. Erro
 * numa tentativa conta como falha; fim da cota, não, e para tudo.
 */
export async function runCases<T extends { id: string }>(
  plan: [T, number][],
  attempt: (item: T) => Promise<boolean>,
): Promise<{ summary: string[]; failed: boolean }> {
  const summary: string[] = [];
  let failed = false;
  for (const [item, count] of plan) {
    let passed = 0;
    let done = 0;
    let quota = false;
    while (done < count && !quota) {
      process.stderr.write(`${item.id} (${done + 1}/${count})\n`);
      try {
        if (await attempt(item)) passed += 1;
      } catch (error) {
        const text = errorText(error);
        console.log(`\n# ${item.id}: ERRO: ${text}`);
        quota = isQuotaError(text);
      }
      if (!quota) done += 1;
    }
    failed ||= passed < count;
    summary.push(`${clean(item.id).padEnd(28)} ${passed}/${done} passaram`);
    if (quota) {
      summary.push('A cota do provedor acabou. Continue depois com: avaliar pendentes');
      break;
    }
  }
  if (plan.length === 0) summary.push('Nada pendente.');
  return { summary, failed };
}
