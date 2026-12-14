import request from 'supertest';
import { ADMIN_EMAIL, ADMIN_PASSWORD, startTestApp, type TestApp } from './support/test-app';

/** Arquivo próprio: derruba o Redis, que não volta. */
describe('Rate limit com o Redis fora do ar (e2e)', () => {
  let ctx: TestApp;

  beforeAll(async () => {
    ctx = await startTestApp();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it('o login falha fechado: erro, nunca tentativa liberada sem limite', async () => {
    await ctx.stopRedis();

    const res = await request(ctx.app.getHttpServer())
      .post('/auth/login')
      .send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD });

    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(res.body).not.toHaveProperty('accessToken');
  });
});
