import { startTestApp, type TestApp } from './support/test-app';

const PROXY = '10.0.0.5';

/**
 * De onde sai o IP dos limites quando há `TRUSTED_PROXIES`. O padrão (sem proxy) está no
 * auth.e2e-spec.ts. O `inject` permite escolher o endereço de quem abre a conexão.
 */
describe('IP do cliente atrás de proxy (e2e)', () => {
  let ctx: TestApp;

  beforeAll(async () => {
    ctx = await startTestApp({ trustedProxies: [PROXY] });
  });

  beforeEach(async () => {
    await ctx.resetRateLimits();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  const attempt = async (remoteAddress: string, forwardedFor: string) => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/auth/login',
      remoteAddress,
      headers: { 'x-forwarded-for': forwardedFor },
      payload: { email: `${crypto.randomUUID()}@e2e.test`, password: 'senha-errada-1' },
    });
    return res.statusCode;
  };

  it('pelo proxy, cada cliente tem o próprio limite, e um IP inventado não o renova', async () => {
    // O proxy acrescenta o IP real no fim; o que vem antes foi o cliente que mandou.
    for (let i = 0; i < 10; i++) {
      expect(await attempt(PROXY, `198.51.100.${i}, 203.0.113.7`)).toBe(401);
    }

    expect(await attempt(PROXY, '198.51.100.99, 203.0.113.7')).toBe(429);
    expect(await attempt(PROXY, '203.0.113.8')).toBe(401);
  });

  it('de quem não é o proxy, o X-Forwarded-For é ignorado', async () => {
    for (let i = 0; i < 10; i++) {
      expect(await attempt('192.0.2.1', `203.0.113.${i}`)).toBe(401);
    }

    expect(await attempt('192.0.2.1', '203.0.113.99')).toBe(429);
    expect(await attempt('192.0.2.2', '203.0.113.99')).toBe(401);
  });
});
