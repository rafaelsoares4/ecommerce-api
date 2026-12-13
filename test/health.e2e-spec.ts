import request from 'supertest';
import { startTestApp, type TestApp } from './support/test-app';

describe('GET /health (e2e, Postgres e Redis reais)', () => {
  let ctx: TestApp;

  beforeAll(async () => {
    ctx = await startTestApp();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it('responde 200 com banco e Redis no ar', async () => {
    const response = await request(ctx.app.getHttpServer()).get('/health').expect(200);

    expect(response.body).toEqual({ status: 'ok', checks: { database: 'up', redis: 'up' } });
  });

  it('responde 503 apontando o Redis quando ele cai', async () => {
    await ctx.stopRedis();

    const response = await request(ctx.app.getHttpServer()).get('/health').expect(503);

    expect(response.body).toMatchObject({
      status: 'error',
      checks: { database: 'up', redis: 'down' },
    });
  });
});
