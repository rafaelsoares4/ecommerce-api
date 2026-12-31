import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { denyReason } from '../core/read-guard.ts';
import type { Evidence, Report } from './schema.ts';

/** Por que a evidência não se sustenta, ou null. Só confere que o trecho existe, não o que diz. */
export function evidenceProblem(root: string, { file, line }: Evidence): string | null {
  const denied = denyReason(root, 'Read', { file_path: file });
  if (denied) return denied;
  let content: string;
  try {
    content = readFileSync(resolve(root, file), 'utf8');
  } catch {
    return 'arquivo não encontrado';
  }
  const lines = content.replace(/\n$/, '').split('\n');
  if (line > lines.length) return `o arquivo tem só ${lines.length} linhas`;
  return null;
}

export function brokenEvidence(root: string, report: Report): string[] {
  return report.ideas.flatMap((idea) =>
    idea.evidence.flatMap((item) => {
      const problem = evidenceProblem(root, item);
      return problem ? [`${idea.title}: ${item.file}:${item.line} (${problem})`] : [];
    }),
  );
}
