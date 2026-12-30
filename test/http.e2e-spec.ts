import request from 'supertest';
import { PrismaService } from '../src/shared/database/prisma.service';
import { BODY_LIMIT_BYTES } from '../src/shared/http/http-server';
import { startTestApp, type TestApp } from './support/test-app';

/** Endurecimento do servidor HTTP e da conexão com o banco (docs/review/infra.md). */
describe('Servidor HTTP (e2e)', () => {
  let ctx: TestApp;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await startTestApp();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  const expectSecurityHeaders = (headers: Record<string, string>) => {
    expect(headers).toMatchObject({
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
      'referrer-policy': 'no-referrer',
    });
    expect(headers['content-type']).toBe('application/json; charset=utf-8');
  };

  it('manda os headers de segurança no sucesso, no 401, no 404 e no 400', async () => {
    expectSecurityHeaders((await http().get('/health').expect(200)).headers);
    expectSecurityHeaders((await http().get('/me').expect(401)).headers);
    expectSecurityHeaders((await http().get('/nao-existe').expect(404)).headers);
    expectSecurityHeaders((await http().post('/auth/login').send({}).expect(400)).headers);
  });

  it('413 para corpo acima do limite, antes de chegar à rota', async () => {
    const res = await http()
      .post('/auth/login')
      .set('content-type', 'application/json')
      .send(JSON.stringify({ email: 'a@b.c', password: 'x'.repeat(BODY_LIMIT_BYTES) }))
      .expect(413);

    expectSecurityHeaders(res.headers);
  });

  it('415 para corpo que não é JSON (formulário, texto, XML)', async () => {
    for (const [type, body] of [
      ['application/x-www-form-urlencoded', 'email=a%40b.c&password=senha-forte-1'],
      ['text/plain', '{"email":"a@b.c","password":"senha-forte-1"}'],
      ['application/xml', '<login/>'],
    ]) {
      await http().post('/auth/login').set('content-type', type).send(body).expect(415);
    }
    // O JSON com charset explícito continua aceito.
    await http()
      .post('/auth/login')
      .set('content-type', 'application/json; charset=utf-8')
      .send('{"email":"ninguem@e2e.test","password":"senha-forte-1"}')
      .expect(401);
  });

  it('400 para JSON com __proto__ (o parser recusa a poluição de protótipo)', async () => {
    const res = await http()
      .post('/auth/login')
      .set('content-type', 'application/json')
      .send('{"email":"a@b.c","password":"senha-forte-1","__proto__":{"admin":true}}')
      .expect(400);

    // Recusado pelo parser do Fastify, antes do DTO (que daria 400 com `issues`).
    expect(res.body.issues).toBeUndefined();
    expect(res.body.message).toMatch(/JSON/);
  });

  it('a conexão com o banco tem statement_timeout e idle_in_transaction_session_timeout', async () => {
    const prisma = ctx.app.get(PrismaService);
    const [row] = await prisma.$queryRaw<{ statement: string; idle: string }[]>`
      SELECT current_setting('statement_timeout') AS statement,
             current_setting('idle_in_transaction_session_timeout') AS idle`;

    expect(row).toEqual({ statement: '10s', idle: '15s' });
  });
});
