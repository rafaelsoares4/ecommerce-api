import { ListObjectsV2Command, PutObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import { randomUUID } from 'node:crypto';
import { connect } from 'node:net';
import request from 'supertest';
import sharp from 'sharp';
import { PrismaService } from '../src/shared/database/prisma.service';
import { BODY_LIMIT_BYTES, IMAGE_LIMIT_BYTES } from '../src/shared/http/http-server';
import { startImageStorage, type TestImageStorage } from './support/image-storage';
import { startTestApp, type TestApp } from './support/test-app';

interface ImageBody {
  id: string;
  url: string;
  alt: string;
  width: number;
  height: number;
  option: { name: string; value: string } | null;
}
interface ProductBody {
  id: string;
  slug: string;
  images: ImageBody[];
  variants: { id: string; sku: string }[];
}

describe('Fotos de produto (e2e, Postgres e S3 reais)', () => {
  let ctx: TestApp;
  let storage: TestImageStorage;
  let s3: S3Client;
  let categoryId: string;
  let photo: Buffer;
  let customerToken: string;
  let seq = 0;

  const http = () => request(ctx.app.getHttpServer());
  const asAdmin = (req: request.Test) => req.auth(ctx.adminToken, { type: 'bearer' });

  const newProduct = async (): Promise<ProductBody> => {
    const n = ++seq;
    const res = await asAdmin(http().post('/admin/products'))
      .send({
        name: `Teclado ${n}`,
        categoryId,
        options: [{ name: 'Cor', values: ['Azul', 'Preto'] }],
        variants: [
          { sku: `TEC-AZ-${n}`, priceCents: 29900, options: { Cor: 'Azul' } },
          { sku: `TEC-PR-${n}`, priceCents: 29900, options: { Cor: 'Preto' } },
        ],
      })
      .expect(201);
    return res.body as ProductBody;
  };

  const upload = (
    productId: string,
    query: Record<string, string> = { alt: 'Teclado visto de cima' },
    file: Buffer = photo,
    type = 'image/png',
  ) =>
    asAdmin(http().post(`/admin/products/${productId}/images`))
      .query(query)
      .set('content-type', type)
      .send(file);

  const uploaded = async (productId: string, query?: Record<string, string>) => {
    const images = ((await upload(productId, query).expect(201)).body as ProductBody).images;
    return images[images.length - 1];
  };

  const storedFiles = async (productId: string) =>
    (
      await s3.send(
        new ListObjectsV2Command({ Bucket: storage.bucket, Prefix: `products/${productId}/` }),
      )
    ).Contents?.map((file) => file.Key) ?? [];

  beforeAll(async () => {
    storage = await startImageStorage();
    s3 = storage.client;
    ctx = await startTestApp({ imageStorage: storage });
    await ctx.app.listen({ port: 0, host: '127.0.0.1' });
    categoryId = (
      (await asAdmin(http().post('/admin/categories')).send({ name: 'Teclados' }).expect(201))
        .body as { id: string }
    ).id;
    customerToken = (
      (
        await http()
          .post('/auth/register')
          .send({ email: 'cliente-fotos@e2e.test', password: 'senha-cliente', name: 'Ana' })
          .expect(201)
      ).body as { accessToken: string }
    ).accessToken;
    photo = await sharp({
      create: { width: 640, height: 480, channels: 3, background: '#1040ff' },
    })
      .png()
      .toBuffer();
  });

  afterAll(async () => {
    await ctx?.close();
    await storage?.stop();
  });

  it('guarda a foto em WebP, aberta para leitura e com cache longo', async () => {
    const product = await newProduct();

    const image = await uploaded(product.id);

    expect(image).toMatchObject({
      alt: 'Teclado visto de cima',
      width: 640,
      height: 480,
      option: null,
    });
    const file = await fetch(image.url);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('image/webp');
    expect(file.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect((await sharp(Buffer.from(await file.arrayBuffer())).metadata()).format).toBe('webp');
  });

  it('aceita uma foto maior que o limite do JSON', async () => {
    const { id } = await newProduct();
    const large = await sharp({
      create: {
        width: 1200,
        height: 900,
        channels: 3,
        background: '#000',
        noise: { type: 'gaussian', mean: 128, sigma: 40 },
      },
    })
      .png()
      .toBuffer();
    expect(large.length).toBeGreaterThan(BODY_LIMIT_BYTES);

    await upload(id, undefined, large).expect(201);
  });

  it('id do produto em maiúsculas na rota guarda a foto no mesmo endereço', async () => {
    const { id } = await newProduct();
    const image = await uploaded(id.toUpperCase());
    expect((await fetch(image.url)).status).toBe(200);
  });

  it('só a pasta das fotos é pública', async () => {
    const image = await uploaded((await newProduct()).id);
    const bucket = image.url.slice(0, image.url.indexOf('/products/'));
    await s3.send(
      new PutObjectCommand({ Bucket: storage.bucket, Key: 'outros/nota.txt', Body: 'x' }),
    );

    expect((await fetch(`${bucket}/outros/nota.txt`)).status).toBe(403);
  });

  it('sem credencial, o armazenamento só deixa ler: nem listar, nem gravar, nem apagar', async () => {
    const image = await uploaded((await newProduct()).id);
    const bucket = image.url.slice(0, image.url.indexOf('/products/'));

    expect((await fetch(`${bucket}?list-type=2`)).status).toBe(403);
    expect((await fetch(image.url, { method: 'PUT', body: 'x' })).status).toBe(403);
    expect((await fetch(image.url, { method: 'DELETE' })).status).toBe(403);
    expect((await fetch(image.url)).status).toBe(200);
  });

  describe('quem pode enviar', () => {
    it('401 sem login e 403 para cliente', async () => {
      const { id } = await newProduct();
      const send = () =>
        http()
          .post(`/admin/products/${id}/images`)
          .query({ alt: 'Foto' })
          .set('content-type', 'image/png');

      await send().send(photo).expect(401);
      await send().auth(customerToken, { type: 'bearer' }).send(photo).expect(403);
      expect(await storedFiles(id)).toEqual([]);
    });

    it('login vencido: quem envia uma foto grande lê o 401, e não um erro de rede', async () => {
      const { id } = await newProduct();
      const body = Buffer.alloc(8 * 1024 * 1024);
      const url = `${await ctx.app.getUrl()}/admin/products/${id}/images?alt=Foto`;
      for (let attempt = 0; attempt < 10; attempt++) {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'image/png', authorization: 'Bearer vencido' },
          body,
        });
        expect(res.status).toBe(401);
        await res.text();
      }
    });

    it('acima do limite, recusa no começo do envio e fecha a conexão, sem esperar o arquivo inteiro', async () => {
      const { id } = await newProduct();
      const { port } = new URL(await ctx.app.getUrl());
      /** Declara 50 MB, manda só o começo e devolve o que a API responde até fechar. */
      const startUpload = (headers: string[]) =>
        new Promise<string>((resolve, reject) => {
          let answer = '';
          const socket = connect(Number(port), '127.0.0.1', () => {
            const head = [
              `POST /admin/products/${id}/images?alt=Foto HTTP/1.1`,
              'Host: localhost',
              'Content-Type: image/png',
              `Content-Length: ${50 * 1024 * 1024}`,
              ...headers,
            ];
            socket.write(`${head.join('\r\n')}\r\n\r\n`);
            socket.write(photo);
          });
          socket.setTimeout(3_000, () => {
            socket.destroy();
            reject(new Error(`A conexão continuou aberta depois de: ${answer.split('\r\n')[0]}`));
          });
          socket.on('data', (chunk) => (answer += chunk.toString()));
          socket.on('error', reject);
          socket.on('close', () => resolve(answer));
        });

      expect(await startUpload([])).toMatch(/^HTTP\/1\.1 401 /);
      expect(await startUpload([`Authorization: Bearer ${ctx.adminToken}`])).toMatch(
        /^HTTP\/1\.1 413 /,
      );
    });

    it('as outras rotas continuam sem aceitar imagem', async () => {
      await http().post('/auth/login').set('content-type', 'image/png').send(photo).expect(415);
      await asAdmin(http().post('/admin/products'))
        .set('content-type', 'image/png')
        .send(photo)
        .expect(415);
    });
  });

  describe('o que é aceito', () => {
    it('415 para corpo que não é imagem, ou sem corpo', async () => {
      const { id } = await newProduct();
      const url = `/admin/products/${id}/images?alt=Foto`;
      await asAdmin(http().post(url)).send({ foto: 'x' }).expect(415);
      await asAdmin(http().post(url)).expect(415);
      await upload(id, undefined, Buffer.from('<svg/>'), 'image/svg+xml').expect(415);
    });

    it('422 quando o conteúdo não é a imagem que o Content-Type diz', async () => {
      const { id } = await newProduct();
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>');
      await upload(id, undefined, svg).expect(422);
      await upload(id, undefined, Buffer.from('MZ programa')).expect(422);
      expect(await storedFiles(id)).toEqual([]);
    });

    it('413 acima do limite, com e sem o tamanho declarado', async () => {
      const { id } = await newProduct();
      const inject = (headers: Record<string, string>, payload: Buffer) =>
        ctx.app.inject({
          method: 'POST',
          url: `/admin/products/${id}/images?alt=Foto`,
          headers: {
            authorization: `Bearer ${ctx.adminToken}`,
            'content-type': 'image/png',
            ...headers,
          },
          payload,
        });
      const tooBig = Buffer.alloc(IMAGE_LIMIT_BYTES + 1);

      expect((await inject({}, tooBig)).statusCode).toBe(413);
      // Tamanho declarado menor que o real: quem decide é a contagem do que chegou.
      expect((await inject({ 'content-length': '10' }, tooBig)).statusCode).toBe(413);
    });

    it('400 sem texto alternativo, ou com a opção pela metade', async () => {
      const { id } = await newProduct();
      await upload(id, {}).expect(400);
      await upload(id, { alt: '   ' }).expect(400);
      await upload(id, { alt: 'Foto', option: 'Cor' }).expect(400);
    });

    it('422 para opção que o produto não tem, e 404 para produto que não existe', async () => {
      const { id } = await newProduct();
      await upload(id, { alt: 'Foto', option: 'Cor', value: 'Verde' }).expect(422);
      await upload('01a00000-0000-7000-8000-000000000000').expect(404);
    });

    it('no máximo 10 fotos, com 20 envios simultâneos, e sem arquivo sobrando', async () => {
      const { id } = await newProduct();

      const results = await Promise.all(Array.from({ length: 20 }, () => upload(id)));

      expect(results.map((r) => r.status).sort()).toEqual([
        ...Array<number>(10).fill(201),
        ...Array<number>(10).fill(422),
      ]);
      const { images } = (await asAdmin(http().get(`/admin/products/${id}`)).expect(200))
        .body as ProductBody;
      expect(images).toHaveLength(10);
      expect(await storedFiles(id)).toHaveLength(10);
    });
  });

  describe('gestão', () => {
    it('reordena, edita e apaga; o arquivo apagado sai do ar', async () => {
      const { id } = await newProduct();
      const first = await uploaded(id, { alt: 'Primeira' });
      const second = await uploaded(id, { alt: 'Segunda' });

      const reordered = await asAdmin(http().put(`/admin/products/${id}/images/order`))
        .send({ imageIds: [second.id, first.id] })
        .expect(200);
      expect((reordered.body as ProductBody).images.map((i) => i.alt)).toEqual([
        'Segunda',
        'Primeira',
      ]);
      await asAdmin(http().put(`/admin/products/${id}/images/order`))
        .send({ imageIds: [second.id] })
        .expect(422);

      const edited = await asAdmin(http().patch(`/admin/images/${first.id}`))
        .send({ alt: 'Azul de frente', option: { name: 'cor', value: 'azul' } })
        .expect(200);
      expect((edited.body as ProductBody).images[1]).toMatchObject({
        alt: 'Azul de frente',
        option: { name: 'Cor', value: 'Azul' },
      });
      const cleared = await asAdmin(http().patch(`/admin/images/${first.id}`))
        .send({ option: null })
        .expect(200);
      expect((cleared.body as ProductBody).images[1]).toMatchObject({
        alt: 'Azul de frente',
        option: null,
      });

      await asAdmin(http().delete(`/admin/images/${second.id}`)).expect(200);
      await asAdmin(http().delete(`/admin/images/${second.id}`)).expect(404);
      expect((await fetch(second.url)).status).toBe(404);
      // A posição que ficou vaga não atrapalha a próxima foto, que entra no fim.
      await uploaded(id, { alt: 'Terceira' });
      const { images } = (await asAdmin(http().get(`/admin/products/${id}`))).body as ProductBody;
      expect(images.map((i) => i.alt)).toEqual(['Azul de frente', 'Terceira']);
    });

    it('foto de outro produto não entra na ordem', async () => {
      const mine = await newProduct();
      const other = await newProduct();
      await uploaded(mine.id);
      const foreign = await uploaded(other.id);

      await asAdmin(http().put(`/admin/products/${mine.id}/images/order`))
        .send({ imageIds: [foreign.id] })
        .expect(422);
    });

    it('401 sem login e 403 para cliente ao editar, reordenar e apagar', async () => {
      const { id } = await newProduct();
      const image = await uploaded(id);
      const asCustomer = (req: request.Test) => req.auth(customerToken, { type: 'bearer' });
      const order = `/admin/products/${id}/images/order`;
      await asCustomer(http().patch(`/admin/images/${image.id}`))
        .send({ alt: 'x' })
        .expect(403);
      await asCustomer(http().delete(`/admin/images/${image.id}`)).expect(403);
      await asCustomer(http().put(order))
        .send({ imageIds: [image.id] })
        .expect(403);
      await http().patch(`/admin/images/${image.id}`).send({ alt: 'x' }).expect(401);
      await http().delete(`/admin/images/${image.id}`).expect(401);
      await http()
        .put(order)
        .send({ imageIds: [image.id] })
        .expect(401);
    });
  });

  it('a vitrine mostra as fotos e a capa, sem as da cor que saiu de linha', async () => {
    const product = await newProduct();
    await uploaded(product.id, { alt: 'Preto', option: 'Cor', value: 'Preto' });
    await uploaded(product.id, { alt: 'Azul', option: 'Cor', value: 'Azul' });
    await uploaded(product.id, { alt: 'Caixa' });
    await asAdmin(http().post(`/admin/products/${product.id}/publish`)).expect(200);

    const page = async () =>
      (await http().get(`/products/${product.slug}`).expect(200)).body as ProductBody;
    const cover = async () => {
      const { items } = (await http().get('/products').expect(200)).body as {
        items: { id: string; cover: ImageBody | null }[];
      };
      return items.find((item) => item.id === product.id)?.cover;
    };
    expect((await page()).images.map((i) => i.alt)).toEqual(['Preto', 'Azul', 'Caixa']);
    expect(await cover()).toMatchObject({ alt: 'Preto', url: expect.stringMatching(/\.webp$/) });

    const black = product.variants.find((v) => v.sku.startsWith('TEC-PR'))!;
    await asAdmin(http().post(`/admin/variants/${black.id}/archive`)).expect(200);

    expect((await page()).images.map((i) => i.alt)).toEqual(['Azul', 'Caixa']);
    expect((await cover())?.alt).toBe('Azul');
  });

  it('produto sem foto tem a capa nula', async () => {
    const product = await newProduct();
    await asAdmin(http().post(`/admin/products/${product.id}/publish`)).expect(200);
    const { items } = (await http().get('/products').expect(200)).body as {
      items: { id: string; cover: unknown }[];
    };
    expect(items.find((item) => item.id === product.id)?.cover).toBeNull();
  });

  it('o banco recusa posição negativa, lado zero e texto alternativo vazio', async () => {
    const { id: productId } = await newProduct();
    const row = { productId, alt: 'Foto', width: 1, height: 1, position: 0 };
    const prisma = ctx.app.get(PrismaService);
    const insert = (change: Partial<typeof row>) =>
      prisma.productImage.create({ data: { id: randomUUID(), ...row, ...change } });

    await expect(insert({ position: -1 })).rejects.toThrow(/product_images_position_check/);
    await expect(insert({ width: 0 })).rejects.toThrow(/product_images_size_check/);
    await expect(insert({ alt: '  ' })).rejects.toThrow(/product_images_alt_check/);
    await expect(insert({})).resolves.toMatchObject({ productId });
  });

  // Por último: derruba o armazenamento.
  it('com o armazenamento fora do ar, 503 no envio, e a exclusão continua valendo', async () => {
    const { id } = await newProduct();
    const image = await uploaded(id);
    await storage.stop();

    await upload(id).expect(503);
    const after = await asAdmin(http().delete(`/admin/images/${image.id}`)).expect(200);

    expect((after.body as ProductBody).images).toEqual([]);
  });
});
