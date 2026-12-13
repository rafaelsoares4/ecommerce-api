import request from 'supertest';
import { ADMIN_KEY, startTestApp, type TestApp } from './support/test-app';

describe('Catálogo (e2e, Postgres real)', () => {
  let ctx: TestApp;
  const http = () => request(ctx.app.getHttpServer());
  const admin = {
    get: (url: string) => http().get(url).set('x-api-key', ADMIN_KEY),
    post: (url: string, body?: object) => http().post(url).set('x-api-key', ADMIN_KEY).send(body),
    patch: (url: string, body: object) => http().patch(url).set('x-api-key', ADMIN_KEY).send(body),
  };

  let roupas: { id: string };
  let camisetas: { id: string };

  const camiseta = (overrides: object = {}) => ({
    name: 'Camiseta Básica',
    description: '100% algodão',
    categoryId: camisetas.id,
    options: [
      { name: 'Cor', values: ['Azul', 'Preto'] },
      { name: 'Tamanho', values: ['P', 'M'] },
    ],
    variants: [
      { sku: 'cam-az-p', priceCents: 5990, options: { Cor: 'Azul', Tamanho: 'P' } },
      { sku: 'CAM-AZ-M', priceCents: 6490, options: { Cor: 'Azul', Tamanho: 'M' } },
    ],
    ...overrides,
  });

  beforeAll(async () => {
    ctx = await startTestApp();
    roupas = (await admin.post('/admin/categories', { name: 'Roupas' }).expect(201)).body;
    camisetas = (
      await admin.post('/admin/categories', { name: 'Camisetas', parentId: roupas.id }).expect(201)
    ).body;
  });

  afterAll(async () => {
    await ctx?.close();
  });

  describe('RBAC nas rotas de gestão', () => {
    it('401 sem credencial', async () => {
      const res = await http().post('/admin/categories').send({ name: 'X' }).expect(401);
      expect(res.body.message).toBe('Autenticação necessária');
    });

    it('401 com a chave errada', async () => {
      await http().get('/admin/products').set('x-api-key', 'errada').expect(401);
    });

    it('as rotas da vitrine continuam públicas', async () => {
      await http().get('/categories').expect(200);
      await http().get('/products').expect(200);
    });
  });

  describe('categorias', () => {
    it('lista em árvore de dois níveis, com slug gerado do nome', async () => {
      const res = await http().get('/categories').expect(200);

      expect(res.body.items).toEqual([
        expect.objectContaining({
          slug: 'roupas',
          children: [expect.objectContaining({ slug: 'camisetas', parentId: roupas.id })],
        }),
      ]);
    });

    it('422 para um terceiro nível', async () => {
      await admin.post('/admin/categories', { name: 'Gola V', parentId: camisetas.id }).expect(422);
    });

    it('409 para slug repetido', async () => {
      await admin.post('/admin/categories', { name: 'Roupas' }).expect(409);
    });
  });

  describe('produto com variações', () => {
    let product: {
      id: string;
      slug: string;
      variants: { id: string; sku: string; label: string; status: string }[];
    };

    it('cria como rascunho, com SKU em maiúsculas e rótulo das variantes', async () => {
      const res = await admin.post('/admin/products', camiseta()).expect(201);
      product = res.body;

      expect(res.body).toMatchObject({
        slug: 'camiseta-basica',
        status: 'DRAFT',
        options: [
          { name: 'Cor', values: ['Azul', 'Preto'] },
          { name: 'Tamanho', values: ['P', 'M'] },
        ],
      });
      expect(
        res.body.variants.map((v: { sku: string; label: string }) => [v.sku, v.label]),
      ).toEqual([
        ['CAM-AZ-P', 'Azul / P'],
        ['CAM-AZ-M', 'Azul / M'],
      ]);
    });

    it('rascunho não aparece na vitrine', async () => {
      await http().get('/products/camiseta-basica').expect(404);
      expect((await http().get('/products').expect(200)).body.items).toEqual([]);
    });

    it('publicado aparece, com o menor preço e só os valores à venda', async () => {
      await admin.post(`/admin/products/${product.id}/publish`).expect(200);

      const res = await http().get('/products/camiseta-basica').expect(200);

      expect(res.body.priceFromCents).toBe(5990);
      // "Preto" foi declarado, mas nenhuma variante preta existe: o seletor não o oferece.
      expect(res.body.options).toEqual([
        { name: 'Cor', values: ['Azul'] },
        { name: 'Tamanho', values: ['P', 'M'] },
      ]);
      expect(res.body).not.toHaveProperty('status');
    });

    it('filtrar pela categoria-pai inclui as subcategorias', async () => {
      const res = await http().get('/products?category=roupas').expect(200);

      expect(res.body.items).toEqual([
        expect.objectContaining({ slug: 'camiseta-basica', priceFromCents: 5990 }),
      ]);
    });

    it('adiciona uma variante com um valor novo de opção', async () => {
      const res = await admin
        .post(`/admin/products/${product.id}/variants`, {
          sku: 'CAM-PR-G',
          priceCents: 6990,
          options: { Cor: 'Preto', Tamanho: 'G' },
        })
        .expect(201);

      expect(res.body.options[1]).toEqual({ name: 'Tamanho', values: ['P', 'M', 'G'] });
      product = res.body;
    });

    it('altera o preço de uma variante', async () => {
      const variant = product.variants.find((v) => v.sku === 'CAM-AZ-P')!;

      await admin.patch(`/admin/variants/${variant.id}`, { priceCents: 4990 }).expect(200);

      expect((await http().get('/products/camiseta-basica')).body.priceFromCents).toBe(4990);
    });
  });

  describe('regras e conflitos', () => {
    it('400 com a lista de campos inválidos', async () => {
      const res = await admin
        .post('/admin/products', camiseta({ name: '', variants: [{ sku: '??', priceCents: 1.5 }] }))
        .expect(400);

      expect(res.body.issues.map((i: { path: string }) => i.path)).toEqual(
        expect.arrayContaining(['name', 'variants.0.sku', 'variants.0.priceCents']),
      );
    });

    it('422 para combinação repetida no mesmo pedido', async () => {
      const variants = [
        { sku: 'A1', priceCents: 100, options: { Cor: 'Azul', Tamanho: 'P' } },
        { sku: 'A2', priceCents: 100, options: { Tamanho: 'P', Cor: 'Azul' } },
      ];
      await admin.post('/admin/products', camiseta({ slug: 'outra', variants })).expect(422);
    });

    it('409 para SKU que já existe em outro produto (unicidade do banco)', async () => {
      const res = await admin
        .post(
          '/admin/products',
          camiseta({
            slug: 'camiseta-premium',
            variants: [
              { sku: 'CAM-AZ-P', priceCents: 100, options: { Cor: 'Azul', Tamanho: 'P' } },
            ],
          }),
        )
        .expect(409);

      expect(res.body.message).toBe('Já existe uma variante com esse SKU');
      // A transação desfez tudo: o produto não ficou gravado pela metade.
      const all = await admin.get('/admin/products').expect(200);
      expect(all.body.items.map((p: { slug: string }) => p.slug)).not.toContain('camiseta-premium');
    });

    it('409 para slug repetido', async () => {
      const res = await admin
        .post(
          '/admin/products',
          camiseta({
            variants: [{ sku: 'NOVO-1', priceCents: 1, options: { Cor: 'Azul', Tamanho: 'P' } }],
          }),
        )
        .expect(409);

      expect(res.body.message).toBe('Já existe um produto com esse slug');
    });

    it('409 para combinação que já existe no produto', async () => {
      const [product] = (await admin.get('/admin/products?status=ACTIVE')).body.items;

      const res = await admin
        .post(`/admin/products/${product.id}/variants`, {
          sku: 'CAM-AZ-P-2',
          priceCents: 100,
          options: { Cor: 'Azul', Tamanho: 'P' },
        })
        .expect(409);

      expect(res.body.message).toBe('Já existe uma variante com essa combinação de opções');
    });

    it('422 ao publicar duas vezes', async () => {
      const [product] = (await admin.get('/admin/products?status=ACTIVE')).body.items;

      await admin.post(`/admin/products/${product.id}/publish`).expect(422);
    });
  });

  describe('arquivar variantes', () => {
    it('não deixa um produto publicado sem variante ativa, nem com pedidos simultâneos', async () => {
      const created = (
        await admin
          .post(
            '/admin/products',
            camiseta({
              name: 'Regata',
              variants: [
                { sku: 'REG-AZ-P', priceCents: 3000, options: { Cor: 'Azul', Tamanho: 'P' } },
                { sku: 'REG-AZ-M', priceCents: 3000, options: { Cor: 'Azul', Tamanho: 'M' } },
              ],
            }),
          )
          .expect(201)
      ).body;
      await admin.post(`/admin/products/${created.id}/publish`).expect(200);

      // As duas variantes arquivadas ao mesmo tempo: sem a trava FOR UPDATE, ambas leriam
      // "2 ativas" e o produto publicado ficaria sem nada à venda.
      const results = await Promise.all(
        created.variants.map((v: { id: string }) => admin.post(`/admin/variants/${v.id}/archive`)),
      );

      expect(results.map((r) => r.status).sort()).toEqual([200, 422]);
      const after = (await admin.get(`/admin/products/${created.id}`)).body;
      expect(after.variants.filter((v: { status: string }) => v.status === 'ACTIVE')).toHaveLength(
        1,
      );
    });
  });

  describe('paginação da vitrine', () => {
    it('percorre as páginas pelo cursor, mais novos primeiro', async () => {
      for (const name of ['Caneca Azul', 'Caneca Preta']) {
        const created = (
          await admin
            .post('/admin/products', {
              name,
              categoryId: roupas.id,
              variants: [{ sku: name.replace(' ', '-'), priceCents: 2500 }],
            })
            .expect(201)
        ).body;
        await admin.post(`/admin/products/${created.id}/publish`).expect(200);
      }

      const first = (await http().get('/products?limit=2').expect(200)).body;
      const second = (await http().get(`/products?limit=2&cursor=${first.nextCursor}`).expect(200))
        .body;

      expect(first.items.map((p: { name: string }) => p.name)).toEqual([
        'Caneca Preta',
        'Caneca Azul',
      ]);
      expect(second.items.map((p: { name: string }) => p.name)).toEqual([
        'Regata',
        'Camiseta Básica',
      ]);
      expect(second.nextCursor).toBeNull();
    });
  });
});
