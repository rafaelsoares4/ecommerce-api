import request from 'supertest';
import { PrismaService } from '../src/shared/database/prisma.service';
import { startTestApp, type TestApp } from './support/test-app';

describe('Auth (e2e, Postgres e Redis reais)', () => {
  let ctx: TestApp;
  const http = () => request(ctx.app.getHttpServer());
  let seq = 0;
  const newEmail = () => `cliente${++seq}@e2e.test`;

  const register = async (email = newEmail(), password = 'senha-forte-1') => {
    const res = await http()
      .post('/auth/register')
      .send({ email, password, name: 'Ana' })
      .expect(201);
    return { email, password, ...(res.body as { accessToken: string; refreshToken: string }) };
  };
  const login = (email: string, password: string) =>
    http().post('/auth/login').send({ email, password });
  const refresh = (refreshToken: string) => http().post('/auth/refresh').send({ refreshToken });
  const me = (accessToken: string) => http().get('/me').auth(accessToken, { type: 'bearer' });

  beforeAll(async () => {
    ctx = await startTestApp();
  });

  beforeEach(async () => {
    await ctx.resetRateLimits();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  describe('cadastro', () => {
    it('cria o cliente já logado, com email normalizado e perfil', async () => {
      const res = await http()
        .post('/auth/register')
        .send({ email: '  Maria@E2E.test ', password: 'senha-forte-1', name: 'Maria' })
        .expect(201);

      expect(res.body).toMatchObject({ tokenType: 'Bearer', expiresIn: 900 });
      const profile = (await me(res.body.accessToken).expect(200)).body;
      expect(profile).toMatchObject({
        email: 'maria@e2e.test',
        role: 'CUSTOMER',
        profile: { name: 'Maria', phone: null, document: null },
      });
      expect(profile).not.toHaveProperty('passwordHash');
    });

    it('409 para email já cadastrado, sem diferenciar maiúsculas', async () => {
      const { email } = await register();

      const res = await http()
        .post('/auth/register')
        .send({ email: email.toUpperCase(), password: 'outra-senha-1', name: 'Outro' })
        .expect(409);
      expect(res.body.message).toBe('Já existe uma conta com esse email');
    });

    it('400 para senha curta e para campo que o cliente não pode definir (role)', async () => {
      await http()
        .post('/auth/register')
        .send({ email: newEmail(), password: 'curta', name: 'Ana' })
        .expect(400);
      const res = await http()
        .post('/auth/register')
        .send({ email: newEmail(), password: 'senha-forte-1', name: 'Ana', role: 'ADMIN' })
        .expect(400);
      expect(res.body.issues).toEqual([expect.objectContaining({ message: expect.any(String) })]);
    });

    it('429 depois de 10 cadastros do mesmo IP na janela', async () => {
      for (let i = 0; i < 10; i++) await register();

      const res = await http()
        .post('/auth/register')
        .send({ email: newEmail(), password: 'senha-forte-1', name: 'Ana' })
        .expect(429);
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    });
  });

  describe('login', () => {
    it('devolve um par de tokens que dá acesso ao /me', async () => {
      const { email, password } = await register();

      const res = await login(email, password).expect(200);

      await me(res.body.accessToken).expect(200);
    });

    it('mesma resposta para senha errada e para email que não existe', async () => {
      const { email } = await register();

      const wrong = await login(email, 'senha-errada-1').expect(401);
      const unknown = await login('ninguem@e2e.test', 'senha-errada-1').expect(401);

      expect(wrong.body).toEqual(unknown.body);
      expect(wrong.body.message).toBe('Email ou senha inválidos');
    });

    it('bloqueia o email depois de 5 tentativas, mesmo com a senha certa', async () => {
      const { email, password } = await register();
      for (let i = 0; i < 5; i++) await login(email, 'senha-errada-1').expect(401);

      const res = await login(email, password).expect(429);

      expect(res.body.message).toBe('Muitas tentativas de login; tente de novo mais tarde');
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    });

    it('bloqueia o IP depois de 10 tentativas, com emails diferentes', async () => {
      for (let i = 0; i < 10; i++) await login(newEmail(), 'senha-errada-1').expect(401);

      const res = await login(newEmail(), 'senha-errada-1').expect(429);
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    });

    it('sem proxy configurado, trocar o X-Forwarded-For não escapa do limite por IP', async () => {
      const attempt = (i: number) =>
        login(newEmail(), 'senha-errada-1').set('x-forwarded-for', `203.0.113.${i}`);
      for (let i = 0; i < 10; i++) await attempt(i).expect(401);

      await attempt(99).expect(429);
    });

    it('o login certo zera o contador de falhas do email', async () => {
      const { email, password } = await register();
      for (let i = 0; i < 4; i++) await login(email, 'senha-errada-1').expect(401);
      await login(email, password).expect(200);

      for (let i = 0; i < 4; i++) await login(email, 'senha-errada-1').expect(401);
      await login(email, password).expect(200);
    });
  });

  describe('access token', () => {
    it('401 para token adulterado, com alg none ou de outro segredo', async () => {
      const { accessToken } = await register();
      const [header, payload] = accessToken.split('.');
      const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${payload}.`;
      const tampered = `${header}.${Buffer.from(
        JSON.stringify({
          ...JSON.parse(Buffer.from(payload, 'base64url').toString()),
          role: 'ADMIN',
        }),
      ).toString('base64url')}.${accessToken.split('.')[2]}`;

      for (const token of [none, tampered]) {
        await http().get('/admin/customers').auth(token, { type: 'bearer' }).expect(401);
      }
    });
  });

  describe('refresh', () => {
    it('troca o refresh token por um par novo; o antigo não vale mais', async () => {
      const session = await register();

      const next = (await refresh(session.refreshToken).expect(200)).body;

      expect(next.refreshToken).not.toBe(session.refreshToken);
      await me(next.accessToken).expect(200);
    });

    it('reuso de um token já trocado derruba a sessão inteira (família)', async () => {
      const session = await register();
      const next = (await refresh(session.refreshToken).expect(200)).body;

      await refresh(session.refreshToken).expect(401);

      // O token legítimo mais novo também morreu: quem roubou e quem perdeu fazem login de novo.
      await refresh(next.refreshToken).expect(401);
    });

    it('duas trocas simultâneas do mesmo token: só uma passa e a sessão é encerrada', async () => {
      const session = await register();

      const results = await Promise.all([
        refresh(session.refreshToken),
        refresh(session.refreshToken),
      ]);

      expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
      const winner = results.find((r) => r.status === 200)!.body;
      await refresh(winner.refreshToken).expect(401);
    });

    it('renova mesmo com um access token inválido ou vencido no header', async () => {
      const session = await register();

      await http()
        .post('/auth/refresh')
        .auth('token-vencido-ou-lixo', { type: 'bearer' })
        .send({ refreshToken: session.refreshToken })
        .expect(200);
    });

    it('401 para token desconhecido', async () => {
      const res = await refresh('token-que-nao-existe').expect(401);
      expect(res.body.message).toBe('Refresh token inválido ou expirado');
    });

    it('outras sessões do mesmo usuário continuam valendo depois de um reuso', async () => {
      const { email, password, refreshToken } = await register();
      const other = (await login(email, password).expect(200)).body;
      await refresh(refreshToken).expect(200);
      await refresh(refreshToken).expect(401);

      await refresh(other.refreshToken).expect(200);
    });
  });

  describe('logout', () => {
    it('encerra a sessão: o refresh token deixa de valer', async () => {
      const { refreshToken } = await register();

      await http().post('/auth/logout').send({ refreshToken }).expect(204);

      await refresh(refreshToken).expect(401);
    });

    it('204 também para token desconhecido (não revela nada)', async () => {
      await http().post('/auth/logout').send({ refreshToken: 'qualquer-coisa' }).expect(204);
    });
  });

  describe('conta desativada', () => {
    it('não faz login nem renova a sessão', async () => {
      const { email, password, refreshToken } = await register();
      const { id } = (await me((await login(email, password)).body.accessToken)).body;

      await http()
        .patch(`/admin/customers/${id}/status`)
        .auth(ctx.adminToken, { type: 'bearer' })
        .send({ status: 'DISABLED' })
        .expect(200);

      await refresh(refreshToken).expect(401);
      const res = await login(email, password).expect(401);
      expect(res.body.message).toBe('Email ou senha inválidos');
    });

    it('a sessão que escapou da revogação não renova e é encerrada', async () => {
      const prisma = ctx.app.get(PrismaService);
      const { accessToken, refreshToken } = await register();
      const { id: userId } = (await me(accessToken)).body as { id: string };
      const { familyId, expiresAt } = await prisma.refreshToken.findFirstOrThrow({
        where: { userId },
      });
      // Outro token vivo da mesma sessão: o usado morre de qualquer jeito, este só com a família.
      await prisma.refreshToken.create({
        data: { userId, familyId, expiresAt, tokenHash: `irmao-${userId}` },
      });
      // Direto no banco, sem revogar: como um login que terminou logo depois da desativação.
      await prisma.user.update({ where: { id: userId }, data: { status: 'DISABLED' } });

      await refresh(refreshToken).expect(401);
      expect(await prisma.refreshToken.count({ where: { userId, revokedAt: null } })).toBe(0);
    });
  });

  describe('regras do banco escritas à mão na migração', () => {
    const prisma = () => ctx.app.get(PrismaService);

    it('CHECK: email fora do formato normalizado é recusado (23514)', async () => {
      await expect(
        prisma().$executeRaw`INSERT INTO users (id, email, password_hash, role, updated_at)
          VALUES (gen_random_uuid(), 'X@Y.com', 'h', 'CUSTOMER', now())`,
      ).rejects.toThrow(/users_email_lowercase_check|23514/);
    });

    it('índice parcial: segundo endereço padrão do mesmo cliente é recusado (23505)', async () => {
      const { accessToken } = await register();
      const { id } = (await me(accessToken)).body;
      const base = {
        recipient: 'A',
        zipCode: '01310100',
        street: 'R',
        district: 'B',
        city: 'C',
        state: 'SP',
      };
      await http()
        .post('/me/addresses')
        .auth(accessToken, { type: 'bearer' })
        .send({ ...base, number: '1' })
        .expect(201);
      await http()
        .post('/me/addresses')
        .auth(accessToken, { type: 'bearer' })
        .send({ ...base, number: '2' })
        .expect(201);

      await expect(
        prisma().$executeRaw`UPDATE addresses SET is_default = true WHERE user_id = ${id}::uuid`,
      ).rejects.toThrow(/addresses_one_default_per_user|23505/);
    });
  });
});
