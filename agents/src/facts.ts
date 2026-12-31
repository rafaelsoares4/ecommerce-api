import type { Report } from './schema.ts';

/** "Já existe", "hoje não há": a frase afirma como o código é. `\b` não serve por causa do acento. */
const CLAIM =
  /(?<!\p{L})(já (há|existe|temos|tem|está|estão|faz|usa)|hoje (o|a|há|não|já)|não (há|existe|temos)|existem?)(?!\p{L})/iu;
/** Coisas do código, que dá para conferir. Frase sobre o negócio não entra. */
const TECHNICAL =
  /(?<!\p{L})(índices?|colunas?|tabelas?|campos?|rotas?|endpoints?|constraints?|check|triggers?|filas?|jobs?|migraç(ão|ões)|enums?)(?!\p{L})|`[^`]+`|\w+_\w+/iu;
const SOURCE = /[\w./-]+\.(ts|md|prisma|sql|json|ya?ml)\b/;

const sentences = (text: string) => text.split(/(?<=[.!?;])\s+/).map((item) => item.trim());

/**
 * Fatos do código afirmados fora do campo `evidence` e sem dizer o arquivo. Não diz que estão
 * errados, só que ninguém mostrou de onde vieram: foi assim que passou um índice inexistente.
 */
export function unsourcedClaims(report: Report): string[] {
  const texts = [
    report.answer,
    ...report.ideas.flatMap((idea) => [idea.problem, idea.proposal, ...Object.values(idea.risks)]),
  ];
  const claims = texts
    .flatMap(sentences)
    .filter((item) => CLAIM.test(item) && isTechnical(item) && !SOURCE.test(item));
  return [...new Set(claims)];
}

/** Separado porque com o `i` um `camelCase` casaria com qualquer palavra. */
const isTechnical = (text: string) => TECHNICAL.test(text) || /\p{Ll}\p{Lu}/u.test(text);
