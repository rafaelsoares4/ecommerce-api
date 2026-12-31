import { z } from 'zod';

const text = (max: number) => z.string().trim().min(1).max(max);

export const evidenceSchema = z.object({
  file: text(200).describe('Caminho relativo à raiz do repositório'),
  line: z.int().min(1).describe('Linha que mostra o fato'),
  shows: text(300).describe('O que esse trecho mostra, em uma frase'),
});

export const ideaSchema = z.object({
  title: text(100),
  kind: z.enum(['feature', 'addition', 'rule']),
  problem: text(700).describe('Problema de quem compra ou de quem opera a loja, sem a solução'),
  evidence: z.array(evidenceSchema).min(1).max(6),
  assumptions: z.array(text(300)).max(5).describe('O que você supôs e não tem como provar aqui'),
  proposal: text(900),
  rules: z.array(text(300)).max(8).describe('Regras de negócio que a proposta cria ou muda'),
  smallestVersion: text(500).describe('A menor versão que já testa a ideia'),
  effort: z.enum(['S', 'M', 'L']).describe('S: até 1 dia. M: até 1 semana. L: mais que isso'),
  risks: z.object({
    value: text(300),
    usability: text(300),
    feasibility: text(300).describe('Fato do código citado aqui leva arquivo:linha'),
    viability: text(300).describe('Negócio, lei, custo e operação'),
  }),
  metric: text(300).describe('Como saber se funcionou'),
  confidence: z.enum(['low', 'medium', 'high']),
});

export const reportSchema = z.object({
  answer: text(1500).describe('Resposta direta ao pedido, com a recomendação'),
  ideas: z.array(ideaSchema).max(5).describe('Da mais para a menos recomendada; pode ser vazia'),
  questions: z.array(text(300)).max(5).describe('O que só a liderança pode responder'),
});

export type Evidence = z.infer<typeof evidenceSchema>;
export type Idea = z.infer<typeof ideaSchema>;
export type Report = z.infer<typeof reportSchema>;

/** O SDK só aceita draft-07; o padrão do Zod é o 2020-12. */
export const reportJsonSchema = z.toJSONSchema(reportSchema, { target: 'draft-7' });
