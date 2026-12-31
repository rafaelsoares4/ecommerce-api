import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { MAINTENANCE_QUEUE } from '../src/modules/jobs/maintenance.jobs';
import { PrismaService } from '../src/shared/database/prisma.service';
import { startTestApp, type TestApp } from './support/test-app';

describe('Jobs de manutenção (e2e, BullMQ no Redis real)', () => {
  let ctx: TestApp;
  let queue: Queue;

  beforeAll(async () => {
    ctx = await startTestApp({ jobs: true });
    queue = new Queue(MAINTENANCE_QUEUE, { connection: { url: ctx.redis.getConnectionUrl() } });
    queue.on('error', () => undefined);
  });

  afterAll(async () => {
    await queue?.close();
    await ctx?.close();
  });

  const until = async (check: () => Promise<boolean>) => {
    for (let i = 0; i < 100; i++) {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('a condição não aconteceu em 10 s');
  };

  it('agenda cada job uma vez', async () => {
    await until(async () => (await queue.getJobSchedulersCount()) === 3);
    const schedulers = await queue.getJobSchedulers();
    expect(schedulers.map((s) => [s.key, Number(s.every)]).sort()).toEqual([
      ['cancel-expired-orders', 60_000],
      ['delete-ended-reservations', 600_000],
      ['settle-payments', 5_000],
    ]);
  });

  it('se o Redis volta vazio, o agendamento é refeito na reconexão', async () => {
    const redis = new Redis(ctx.redis.getConnectionUrl());
    await redis.del(...(await redis.keys(`bull:${MAINTENANCE_QUEUE}:*`)));
    expect(await queue.getJobSchedulersCount()).toBe(0);
    // Derruba as outras conexões, como num reinício do Redis; o ioredis reconecta sozinho.
    await redis.client('KILL', 'TYPE', 'normal', 'SKIPME', 'yes');
    await redis.quit();
    await until(async () => (await queue.getJobSchedulersCount()) === 3);
  });

  it('o worker cancela o pedido vencido, apaga a reserva acabada e encerra a cobrança', async () => {
    const prisma = ctx.app.get(PrismaService);
    const past = new Date(Date.now() - 60 * 60_000);
    const user = await prisma.user.findFirstOrThrow({ select: { id: true } });
    const category = await prisma.category.create({ data: { name: 'Jobs', slug: 'jobs' } });
    const product = await prisma.product.create({
      data: {
        name: 'Jobs',
        slug: 'jobs',
        description: '',
        categoryId: category.id,
        variants: { create: { sku: 'JOBS', priceCents: 100, optionsKey: '' } },
      },
      select: { variants: { select: { id: true } } },
    });
    const variantId = product.variants[0].id;
    await prisma.inventoryLevel.create({ data: { variantId, onHand: 1 } });
    const order = await prisma.order.create({
      data: {
        userId: user.id,
        subtotalCents: 100,
        shippingCents: 0,
        totalCents: 100,
        recipient: 'Ana',
        zipCode: '50030230',
        street: 'Rua',
        number: '1',
        district: 'Centro',
        city: 'Recife',
        state: 'PE',
        expiresAt: past,
        idempotencyKey: 'jobs-e2e-000000000',
        requestHash: 'x',
      },
    });
    await prisma.stockReservation.create({
      data: {
        holder: `order:${order.id}`,
        variantId,
        quantity: 1,
        heldSince: past,
        expiresAt: past,
      },
    });

    // Vencida sem o gateway ter respondido à criação.
    await prisma.payment.create({
      data: { orderId: order.id, amountCents: 100, expiresAt: past, nextCheckAt: past },
    });

    await queue.add('cancel-expired-orders', {});
    await queue.add('delete-ended-reservations', {});
    await queue.add('settle-payments', {});

    await until(async () => {
      const { status } = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
      const expired = await prisma.payment.count({ where: { status: 'EXPIRED' } });
      const reservations = await prisma.stockReservation.count();
      return status === 'CANCELED' && reservations === 0 && expired === 1;
    });
  });

  // Fica por último: derruba o Redis.
  it('com o Redis fora do ar, a API responde e a aplicação desliga', async () => {
    await queue.close();
    await ctx.stopRedis();
    const response = await ctx.app.inject({ method: 'GET', url: '/products' });
    expect(response.statusCode).toBe(200);
    const started = Date.now();
    await ctx.app.close();
    expect(Date.now() - started).toBeLessThan(10_000);
  });
});
