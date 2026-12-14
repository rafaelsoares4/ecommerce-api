import request from 'supertest';
import { PrismaService } from '../src/shared/database/prisma.service';
import { startTestApp, type TestApp } from './support/test-app';

describe('Catálogo (e2e, Postgres real)', () => {
  let ctx: TestApp;
  const http = () => request(ctx.app.getHttpServer());
  const admin = {
    get: (url: string) => http().get(url).auth(ctx.adminToken, { type: 'bearer' }),
    post: (url: string, body?: object) =>
      http().post(url).auth(ctx.adminToken, { type: 'bearer' }).send(body),
    patch: (url: string, body: object) =>
      http().patch(url).auth(ctx.adminToken, { type: 'bearer' }).send(body),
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

    it('401 com token inválido, mesmo numa rota pública', async () => {
      await http().get('/admin/products').auth('nao-e-um-jwt', { type: 'bearer' }).expect(401);
      await http().get('/products').auth('nao-e-um-jwt', { type: 'bearer' }).expect(401);
    });

    it('403 para cliente logado sem a permissão catalog:write', async () => {
      const { accessToken } = (
        await http()
          .post('/auth/register')
          .send({ email: 'cliente-rbac@e2e.test', password: 'senha-cliente', name: 'Cliente' })
          .expect(201)
      ).body;

      const res = await http()
        .post('/admin/categories')
        .auth(accessToken, { type: 'bearer' })
        .send({ name: 'X' })
        .expect(403);
      expect(res.body.message).toBe('Permissão necessária: catalog:write');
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

  describe('gestão: edição, ciclo de vida e variantes', () => {
    const missingId = '0190a000-0000-7000-8000-000000000000';
    const bermuda = (suffix: string) =>
      camiseta({
        name: `Bermuda ${suffix}`,
        variants: [
          { sku: `BER-${suffix}-AZ-P`, priceCents: 7990, options: { Cor: 'Azul', Tamanho: 'P' } },
          { sku: `BER-${suffix}-AZ-M`, priceCents: 7990, options: { Cor: 'Azul', Tamanho: 'M' } },
        ],
      });

    it('edita o produto; 409 para slug de outro produto, 422 para categoria inexistente, 404 para id inexistente', async () => {
      const created = (await admin.post('/admin/products', bermuda('ED')).expect(201)).body;
      const other = (await admin.post('/admin/products', bermuda('ED2')).expect(201)).body;

      const res = await admin
        .patch(`/admin/products/${created.id}`, { name: 'Bermuda Jeans', categoryId: roupas.id })
        .expect(200);
      expect(res.body).toMatchObject({ name: 'Bermuda Jeans', category: { id: roupas.id } });

      const conflict = await admin
        .patch(`/admin/products/${created.id}`, { slug: other.slug })
        .expect(409);
      expect(conflict.body.message).toBe('Já existe um produto com esse slug');

      const noCategory = await admin
        .patch(`/admin/products/${created.id}`, { categoryId: missingId })
        .expect(422);
      expect(noCategory.body.message).toBe('A categoria não existe');

      await admin.patch(`/admin/products/${missingId}`, { name: 'X' }).expect(404);
      await admin.get(`/admin/products/${missingId}`).expect(404);
    });

    it('despublica, arquiva e restaura o produto', async () => {
      const created = (await admin.post('/admin/products', bermuda('CV')).expect(201)).body;
      const slug = created.slug as string;
      await admin.post(`/admin/products/${created.id}/publish`).expect(200);
      await http().get(`/products/${slug}`).expect(200);

      const unpublished = await admin.post(`/admin/products/${created.id}/unpublish`).expect(200);
      expect(unpublished.body.status).toBe('DRAFT');
      await http().get(`/products/${slug}`).expect(404);

      const archived = await admin.post(`/admin/products/${created.id}/archive`).expect(200);
      expect(archived.body.status).toBe('ARCHIVED');
      const blocked = await admin
        .post(`/admin/products/${created.id}/variants`, {
          sku: 'BER-CV-PR-P',
          priceCents: 7990,
          options: { Cor: 'Preto', Tamanho: 'P' },
        })
        .expect(422);
      expect(blocked.body.message).toBe('Restaure o produto antes de adicionar variantes');

      const restored = await admin.post(`/admin/products/${created.id}/restore`).expect(200);
      expect(restored.body.status).toBe('DRAFT');
      await admin.post(`/admin/products/${created.id}/restore`).expect(422);
      await admin.post(`/admin/products/${missingId}/archive`).expect(404);
    });

    it('arquiva e restaura uma variante; 404 para variante inexistente', async () => {
      const created = (await admin.post('/admin/products', bermuda('VR')).expect(201)).body;
      const [variant] = created.variants as { id: string }[];

      await admin.post(`/admin/variants/${variant.id}/archive`).expect(200);
      const restored = await admin.post(`/admin/variants/${variant.id}/restore`).expect(200);
      expect(restored.body.variants.find((v: { id: string }) => v.id === variant.id).status).toBe(
        'ACTIVE',
      );

      const again = await admin.post(`/admin/variants/${variant.id}/restore`).expect(422);
      expect(again.body.message).toBe('A variante já está ativa');
      await admin.post(`/admin/variants/${missingId}/archive`).expect(404);
      await admin.post(`/admin/variants/${missingId}/restore`).expect(404);
    });

    it('valor de opção em outra grafia é o mesmo valor: não duplica valor nem combinação', async () => {
      const created = (await admin.post('/admin/products', bermuda('GR')).expect(201)).body;

      const duplicated = await admin
        .post(`/admin/products/${created.id}/variants`, {
          sku: 'BER-GR-AZ-P-2',
          priceCents: 7990,
          options: { cor: 'azul', Tamanho: 'p' },
        })
        .expect(409);
      expect(duplicated.body.message).toBe('Já existe uma variante com essa combinação de opções');

      const added = await admin
        .post(`/admin/products/${created.id}/variants`, {
          sku: 'BER-GR-PR-P',
          priceCents: 7990,
          options: { Cor: 'PRETO', Tamanho: 'P' },
        })
        .expect(201);
      expect(added.body.options[0]).toEqual({ name: 'Cor', values: ['Azul', 'Preto'] });
      expect(added.body.variants.find((v: { sku: string }) => v.sku === 'BER-GR-PR-P').label).toBe(
        'Preto / P',
      );
    });

    it('na criação, a variante em outra grafia usa o valor declarado; duas grafias da mesma combinação são 422', async () => {
      const res = await admin
        .post('/admin/products', {
          ...bermuda('CG'),
          variants: [{ sku: 'BER-CG-1', priceCents: 7990, options: { cor: 'azul', tamanho: 'p' } }],
        })
        .expect(201);
      expect(res.body.variants[0]).toMatchObject({
        label: 'Azul / P',
        options: { Cor: 'Azul', Tamanho: 'P' },
      });

      const repeated = await admin
        .post('/admin/products', {
          ...bermuda('CR'),
          variants: [
            { sku: 'BER-CR-1', priceCents: 7990, options: { Cor: 'Azul', Tamanho: 'P' } },
            { sku: 'BER-CR-2', priceCents: 7990, options: { cor: 'AZUL', tamanho: 'p' } },
          ],
        })
        .expect(422);
      expect(repeated.body.message).toBe('Combinação repetida: Azul / P');
    });

    it('400 para "=" ou "|" em opção (são os separadores da chave da combinação)', async () => {
      const res = await admin
        .post(
          '/admin/products',
          camiseta({
            name: 'Meia',
            options: [{ name: 'Cor', values: ['Azul|Tamanho=M'] }],
            variants: [{ sku: 'MEIA-1', priceCents: 1000, options: { Cor: 'Azul|Tamanho=M' } }],
          }),
        )
        .expect(400);
      expect(res.body.issues).toEqual(
        expect.arrayContaining([
          { path: 'options.0.values.0', message: 'não use "=" nem "|"' },
          { path: 'variants.0.options.Cor', message: 'não use "=" nem "|"' },
        ]),
      );
    });

    it('400 para mais de 3 opções na variante, antes da checagem de duplicatas', async () => {
      const created = (await admin.post('/admin/products', bermuda('MX')).expect(201)).body;
      // Mais de 3 chaves E uma duplicata: com o abort, só o erro do teto aparece. Sem ele, a
      // checagem quadrática de duplicatas também rodaria e somaria um segundo erro.
      const options = { Cor: 'Azul', cor: 'Verde', Tamanho: 'M', Material: 'Linho' };

      const res = await admin
        .post(`/admin/products/${created.id}/variants`, { sku: 'BER-MX-X', priceCents: 1, options })
        .expect(400);
      expect(res.body.issues).toEqual([{ path: 'options', message: 'no máximo 3 opções' }]);
    });

    it('arquivar a mesma variante duas vezes ao mesmo tempo: uma passa, a outra é 422 "já arquivada"', async () => {
      const created = (await admin.post('/admin/products', bermuda('AR')).expect(201)).body;
      const [variant] = created.variants as { id: string }[];

      const results = await Promise.all([
        admin.post(`/admin/variants/${variant.id}/archive`),
        admin.post(`/admin/variants/${variant.id}/archive`),
      ]);

      expect(results.map((r) => r.status).sort()).toEqual([200, 422]);
      expect(results.find((r) => r.status === 422)!.body.message).toBe(
        'A variante já está arquivada',
      );
    });

    it('o banco recusa preço negativo mesmo fora da API (CHECK price_cents >= 0)', async () => {
      const created = (await admin.post('/admin/products', bermuda('CK')).expect(201)).body;
      const prisma = ctx.app.get(PrismaService);

      await expect(
        prisma.$executeRaw`UPDATE product_variants SET price_cents = -1 WHERE id = ${created.variants[0].id}::uuid`,
      ).rejects.toThrow(/check constraint/i);
    });

    it('400 para a mesma opção escolhida duas vezes (outra grafia ou espaços)', async () => {
      const created = (await admin.post('/admin/products', bermuda('DP')).expect(201)).body;

      for (const options of [
        { Cor: 'Azul', cor: 'Preto', Tamanho: 'P' },
        { ' Cor ': 'Azul', Cor: 'Preto', Tamanho: 'P' },
      ]) {
        const res = await admin
          .post(`/admin/products/${created.id}/variants`, {
            sku: 'BER-DP-X',
            priceCents: 7990,
            options,
          })
          .expect(400);
        expect(res.body.issues).toEqual([
          { path: 'options', message: 'opção escolhida mais de uma vez' },
        ]);
      }
    });

    it('edita a categoria; 409 para slug repetido e 404 para id inexistente', async () => {
      const created = (await admin.post('/admin/categories', { name: 'Calçados' }).expect(201))
        .body;

      const res = await admin
        .patch(`/admin/categories/${created.id}`, { name: 'Sapatos', slug: 'sapatos' })
        .expect(200);
      expect(res.body).toMatchObject({ name: 'Sapatos', slug: 'sapatos' });

      await admin.patch(`/admin/categories/${created.id}`, { slug: 'roupas' }).expect(409);
      await admin.patch(`/admin/categories/${missingId}`, { name: 'X' }).expect(404);
    });
  });
});
