import request from 'supertest';
import { startTestApp, type TestApp } from './support/test-app';

describe('Clientes (e2e, Postgres e Redis reais)', () => {
  let ctx: TestApp;
  const http = () => request(ctx.app.getHttpServer());
  let seq = 0;

  /** Cliente novo, já logado: devolve o token e o id. */
  const newCustomer = async () => {
    const email = `cliente${++seq}@e2e.test`;
    const { accessToken } = (
      await http()
        .post('/auth/register')
        .send({ email, password: 'senha-forte-1', name: `Cliente ${seq}` })
        .expect(201)
    ).body;
    const { id } = (await http().get('/me').auth(accessToken, { type: 'bearer' })).body;
    const as = (token: string) => ({
      get: (url: string) => http().get(url).auth(token, { type: 'bearer' }),
      post: (url: string, body: object) =>
        http().post(url).auth(token, { type: 'bearer' }).send(body),
      patch: (url: string, body: object) =>
        http().patch(url).auth(token, { type: 'bearer' }).send(body),
      delete: (url: string) => http().delete(url).auth(token, { type: 'bearer' }),
    });
    return { id: id as string, email, token: accessToken as string, ...as(accessToken) };
  };
  const admin = () => ({
    get: (url: string) => http().get(url).auth(ctx.adminToken, { type: 'bearer' }),
    patch: (url: string, body: object) =>
      http().patch(url).auth(ctx.adminToken, { type: 'bearer' }).send(body),
  });

  const address = (overrides: object = {}) => ({
    recipient: 'Ana Souza',
    zipCode: '01310-100',
    street: 'Av. Paulista',
    number: '1000',
    district: 'Bela Vista',
    city: 'São Paulo',
    state: 'sp',
    ...overrides,
  });

  beforeAll(async () => {
    ctx = await startTestApp();
  });

  beforeEach(async () => {
    await ctx.resetRateLimits();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  describe('/me', () => {
    it('401 sem login', async () => {
      await http().get('/me').expect(401);
      await http().get('/me/addresses').expect(401);
    });

    it('atualiza nome, telefone e CPF, guardando só os dígitos', async () => {
      const customer = await newCustomer();

      const res = await customer
        .patch('/me', { name: 'Ana Souza', phone: '(11) 98765-4321', document: '529.982.247-25' })
        .expect(200);

      expect(res.body.profile).toEqual({
        name: 'Ana Souza',
        phone: '11987654321',
        document: '52998224725',
      });
    });

    it('400 para CPF com dígito verificador errado; null apaga o telefone', async () => {
      const customer = await newCustomer();
      await customer.patch('/me', { phone: '11987654321' }).expect(200);

      const invalid = await customer.patch('/me', { document: '529.982.247-24' }).expect(400);
      expect(invalid.body.issues).toEqual([{ path: 'document', message: 'CPF inválido' }]);

      const cleared = await customer.patch('/me', { phone: null }).expect(200);
      expect(cleared.body.profile.phone).toBeNull();
    });

    it('409 para CPF que já está em outra conta', async () => {
      const [first, second] = [await newCustomer(), await newCustomer()];
      await first.patch('/me', { document: '111.444.777-35' }).expect(200);

      const res = await second.patch('/me', { document: '11144477735' }).expect(409);

      expect(res.body.message).toBe('Esse CPF já está em outra conta');
    });

    it('limita as tentativas de CPF por cliente (o 409 não vira oráculo)', async () => {
      const customer = await newCustomer();
      const taken = await newCustomer();
      await taken.patch('/me', { document: '123.456.789-09' }).expect(200);

      for (let i = 0; i < 5; i++) {
        await customer.patch('/me', { document: '12345678909' }).expect(409);
      }
      const res = await customer.patch('/me', { document: '987.654.321-00' }).expect(429);
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);

      // Mudar só o nome continua livre.
      await customer.patch('/me', { name: 'Outro nome' }).expect(200);
    });

    it('admin não tem perfil de cliente', async () => {
      const res = await admin().get('/me').expect(200);
      expect(res.body).toMatchObject({ role: 'ADMIN', profile: null });

      await http()
        .patch('/me')
        .auth(ctx.adminToken, { type: 'bearer' })
        .send({ name: 'X' })
        .expect(404);
    });
  });

  describe('endereços', () => {
    it('o primeiro vira o padrão; marcar outro desmarca o anterior', async () => {
      const customer = await newCustomer();

      const first = (await customer.post('/me/addresses', address()).expect(201)).body;
      expect(first).toMatchObject({ isDefault: true, zipCode: '01310100', state: 'SP' });

      const second = (
        await customer
          .post('/me/addresses', address({ number: '2000', isDefault: true }))
          .expect(201)
      ).body;

      const list = (await customer.get('/me/addresses').expect(200)).body.items;
      expect(list.map((a: { id: string; isDefault: boolean }) => [a.id, a.isDefault])).toEqual([
        [second.id, true],
        [first.id, false],
      ]);
    });

    it('400 para CEP e UF inválidos', async () => {
      const customer = await newCustomer();

      const res = await customer
        .post('/me/addresses', address({ zipCode: '123', state: 'XX' }))
        .expect(400);

      expect(res.body.issues.map((i: { path: string }) => i.path).sort()).toEqual([
        'state',
        'zipCode',
      ]);
    });

    it('endereço de outro cliente é 404: não lê, não altera, não apaga', async () => {
      const [owner, other] = [await newCustomer(), await newCustomer()];
      const created = (await owner.post('/me/addresses', address()).expect(201)).body;

      await other.patch(`/me/addresses/${created.id}`, { number: '1' }).expect(404);
      await other.delete(`/me/addresses/${created.id}`).expect(404);
      expect((await other.get('/me/addresses').expect(200)).body.items).toEqual([]);

      const intact = (await owner.get('/me/addresses')).body.items[0];
      expect(intact).toMatchObject({ id: created.id, number: '1000' });
    });

    it('edita e apaga o próprio endereço', async () => {
      const customer = await newCustomer();
      const created = (await customer.post('/me/addresses', address()).expect(201)).body;

      const updated = await customer
        .patch(`/me/addresses/${created.id}`, { complement: 'Apto 12' })
        .expect(200);
      expect(updated.body.complement).toBe('Apto 12');

      await customer.delete(`/me/addresses/${created.id}`).expect(204);
      expect((await customer.get('/me/addresses')).body.items).toEqual([]);
    });

    it('limite de 10 endereços, também com pedidos simultâneos', async () => {
      const customer = await newCustomer();
      for (let i = 0; i < 9; i++) {
        await customer.post('/me/addresses', address({ number: String(i) })).expect(201);
      }

      // Sem a trava do perfil, as duas leriam "9" e o cliente ficaria com 11.
      const results = await Promise.all([
        customer.post('/me/addresses', address({ number: 'a' })),
        customer.post('/me/addresses', address({ number: 'b' })),
      ]);

      expect(results.map((r) => r.status).sort()).toEqual([201, 422]);
      expect((await customer.get('/me/addresses')).body.items).toHaveLength(10);
    });

    it('dois "marcar como padrão" simultâneos deixam um único padrão', async () => {
      const customer = await newCustomer();
      const ids: string[] = [];
      for (const number of ['1', '2', '3']) {
        ids.push((await customer.post('/me/addresses', address({ number })).expect(201)).body.id);
      }

      const results = await Promise.all(
        ids.slice(1).map((id) => customer.patch(`/me/addresses/${id}`, { isDefault: true })),
      );

      expect(results.map((r) => r.status)).toEqual([200, 200]);
      const defaults = (await customer.get('/me/addresses')).body.items.filter(
        (a: { isDefault: boolean }) => a.isDefault,
      );
      expect(defaults).toHaveLength(1);
    });
  });

  describe('gestão de clientes (admin)', () => {
    it('lista sem CPF e telefone; o detalhe traz os dois', async () => {
      const customer = await newCustomer();
      await customer.patch('/me', { phone: '11987654321', document: '390.533.447-05' }).expect(200);

      const list = (await admin().get('/admin/customers?limit=50').expect(200)).body.items;
      const summary = list.find((c: { id: string }) => c.id === customer.id);
      expect(summary).toEqual({
        id: customer.id,
        email: customer.email,
        name: expect.any(String),
        status: 'ACTIVE',
        createdAt: expect.any(String),
      });

      const detail = (await admin().get(`/admin/customers/${customer.id}`).expect(200)).body;
      expect(detail).toMatchObject({ phone: '11987654321', document: '39053344705' });
    });

    it('pagina pelo cursor, mais novos primeiro', async () => {
      await newCustomer();
      await newCustomer();

      const first = (await admin().get('/admin/customers?limit=1').expect(200)).body;
      const second = (
        await admin().get(`/admin/customers?limit=1&cursor=${first.nextCursor}`).expect(200)
      ).body;

      expect(second.items[0].id < first.items[0].id).toBe(true);
    });

    it('cliente não acessa a gestão (403); admin não aparece como cliente (404)', async () => {
      const customer = await newCustomer();
      await customer.get('/admin/customers').expect(403);

      const { id: adminId } = (await admin().get('/me')).body;
      await admin().get(`/admin/customers/${adminId}`).expect(404);
      await admin().patch(`/admin/customers/${adminId}/status`, { status: 'DISABLED' }).expect(404);
    });

    it('desativa e reativa um cliente', async () => {
      const customer = await newCustomer();

      const disabled = await admin()
        .patch(`/admin/customers/${customer.id}/status`, { status: 'DISABLED' })
        .expect(200);
      expect(disabled.body.status).toBe('DISABLED');

      await admin()
        .patch(`/admin/customers/${customer.id}/status`, { status: 'ACTIVE' })
        .expect(200);
      await http()
        .post('/auth/login')
        .send({ email: customer.email, password: 'senha-forte-1' })
        .expect(200);
    });
  });
});
