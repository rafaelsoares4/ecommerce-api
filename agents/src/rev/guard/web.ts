/** Os domínios oficiais de `docs/review/sources/README.md`; um teste confere que são os mesmos. */
export const REVIEW_DOMAINS = [
  'docs.nestjs.com',
  'fastify.dev',
  'prisma.io',
  'postgresql.org',
  'zod.dev',
  'typescriptlang.org',
  'typescript-eslint.io',
  'github.com',
  'docs.bullmq.io',
  'sharp.pixelplumbing.com',
  'docs.aws.amazon.com',
  'owasp.org',
  'cheatsheetseries.owasp.org',
  'nodejs.org',
  'redis.io',
  'docs.github.com',
  'docs.npmjs.com',
  'code.claude.com',
  'langfuse.com',
  'jestjs.io',
  'node.testcontainers.org',
];

export function checkUrl(value: unknown): string | null {
  const url = typeof value === 'string' && URL.canParse(value) ? new URL(value) : null;
  const host = url?.hostname.replace(/^www\./, '') ?? '';
  if (url?.protocol !== 'https:' || !REVIEW_DOMAINS.includes(host)) {
    return 'Só os domínios oficiais de docs/review/sources/README.md';
  }
  // Um endereço longo serve para levar dados embora, não para ler documentação.
  return url.href.length > 250 || url.search.length > 100 || url.username || url.password
    ? 'Endereço com dados demais'
    : null;
}
