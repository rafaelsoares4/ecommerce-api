import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { z } from 'zod';

/** A versão das execuções gravadas antes de ela existir. */
export const NO_VERSION = 'unversioned';

const RUN_ID = /^\d{8}-\d{6}-[0-9a-f]{4}$/;

export function newRunId(now = new Date(), random = randomBytes(2).toString('hex')): string {
  const digits = now.toISOString().replace(/\D/g, '');
  return `${digits.slice(0, 8)}-${digits.slice(8, 14)}-${random.slice(0, 4)}`;
}

/** Cada execução é um JSON numa pasta fora do git, conferido pelo formato do agente ao ler. */
export function runStore<T extends { id: string }>(schema: z.ZodType<T>) {
  function load(dir: string, id: string): T {
    if (!RUN_ID.test(id)) throw new Error(`Execução inválida: ${id}`);
    const file = join(dir, `${id}.json`);
    if (!existsSync(file)) throw new Error(`Execução não encontrada: ${id}`);
    return schema.parse(JSON.parse(readFileSync(file, 'utf8')));
  }
  function save(dir: string, run: T): void {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${run.id}.json`), `${JSON.stringify(run, null, 2)}\n`);
  }
  /** Todas as execuções guardadas, da mais antiga para a mais nova. */
  function list(dir: string): T[] {
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .map((name) => name.replace(/\.json$/, ''))
      .filter((id) => RUN_ID.test(id))
      .sort()
      .map((id) => load(dir, id));
  }
  return { load, save, list };
}
