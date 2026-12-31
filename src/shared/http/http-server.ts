import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';

/** Maior corpo aceito. A API só recebe JSON pequeno; acima disso o Fastify responde 413. */
export const BODY_LIMIT_BYTES = 64 * 1024;

/**
 * Headers de toda resposta (OWASP REST Security Cheat Sheet; ASVS 5.0 14.3.2). A API só fala
 * JSON: nada de cache de resposta com dado pessoal, nada de o navegador adivinhar o tipo ou
 * abrir a resposta num frame. O HSTS fica no proxy com TLS, que é quem sabe que há HTTPS.
 */
const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
};

/**
 * O adaptador HTTP da aplicação. O `main.ts` e o e2e usam este mesmo, para as opções de
 * segurança serem testadas.
 *
 * `trustedProxies` vem de `TRUSTED_PROXIES`. O `X-Forwarded-For` só vale quando a conexão chega
 * de um deles; de qualquer outro endereço é ignorado, e o IP dos limites é o do socket.
 */
export function createHttpAdapter(trustedProxies: readonly string[]): FastifyAdapter {
  return new FastifyAdapter({
    // O padrão do Fastify é 0 (sem limite); sem proxy reverso na frente, um cliente lento
    // seguraria a conexão indefinidamente.
    requestTimeout: 30_000,
    bodyLimit: BODY_LIMIT_BYTES,
    // Nunca `true`, que confiaria em qualquer um (ver docs/review/infra.md).
    trustProxy: trustedProxies.length > 0 && [...trustedProxies],
  });
}

/**
 * Opções de criação da aplicação Nest. `bodyParser: false` tira os parsers que o FastifyAdapter
 * do Nest registra (JSON e `application/x-www-form-urlencoded`): fica só o parser JSON do próprio
 * Fastify, com o `bodyLimit` e a recusa de `__proto__`.
 */
export const HTTP_APP_OPTIONS = { bodyParser: false } as const;

/**
 * Config de rota (`@RouteConfig(RAW_BODY)`): ela recebe o corpo como Buffer, sem interpretar,
 * para conferir uma assinatura antes.
 */
export const RAW_BODY = { rawBody: true } as const;

/** Configuração aplicada antes de a aplicação registrar as rotas. */
export function configureHttpApp(app: NestFastifyApplication): void {
  const server = app.getHttpAdapter().getInstance();
  // A API só aceita JSON: corpo de outro tipo (formulário, texto, XML) recebe 415.
  server.removeContentTypeParser('text/plain');
  // O mesmo parser JSON do Fastify, com a recusa de `__proto__`, menos nas rotas `rawBody`.
  const parseJson = server.getDefaultJsonParser('error', 'error');
  server.addContentTypeParser<Buffer>(
    'application/json',
    { parseAs: 'buffer' },
    (request, body, done) => {
      const config = request.routeOptions.config as Partial<typeof RAW_BODY>;
      if (config.rawBody) return done(null, body);
      return parseJson(request, body.toString('utf8'), done);
    },
  );
  server.addHook('onSend', async (_request, reply, payload) => {
    void reply.headers(SECURITY_HEADERS);
    // Quem quiser cache (uma vitrine pública, no futuro) define o próprio Cache-Control.
    if (!reply.hasHeader('cache-control')) void reply.header('cache-control', 'no-store');
    return payload;
  });
}
