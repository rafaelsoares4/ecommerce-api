import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { PrismaService } from '../../src/shared/database/prisma.service';
import type { TestApp } from './test-app';

export const ADDRESS = {
  recipient: 'Ana Souza',
  zipCode: '50030230',
  street: 'Rua da Aurora',
  number: '100',
  district: 'Boa Vista',
  city: 'Recife',
  state: 'PE',
};

export interface OrderBody {
  id: string;
  status: string;
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  payUntil: string | null;
  paidAt: string | null;
  cancelReason: string | null;
  refundPending: boolean;
  refundedAt: string | null;
  items: { variantId: string; sku: string; unitPriceCents: number; quantity: number }[];
  address: Record<string, unknown>;
  history: { status?: string; to?: string; actorId?: string | null }[];
}

/** Loja de teste: clientes com endereço, variantes à venda e pedidos feitos pela API. */
export async function openShop(ctx: TestApp) {
  const prisma = ctx.app.get(PrismaService);
  const http = () => request(ctx.app.getHttpServer());
  const as = (token: string) => ({
    get: (url: string) => http().get(url).auth(token, { type: 'bearer' }),
    post: (url: string, body?: object) =>
      http().post(url).auth(token, { type: 'bearer' }).send(body),
    put: (url: string, body: object) => http().put(url).auth(token, { type: 'bearer' }).send(body),
    patch: (url: string, body: object) =>
      http().patch(url).auth(token, { type: 'bearer' }).send(body),
    delete: (url: string) => http().delete(url).auth(token, { type: 'bearer' }),
  });
  const admin = () => as(ctx.adminToken);

  let seq = 0;
  /** Cliente com um endereço em PE. */
  const newCustomer = async () => {
    await ctx.resetRateLimits();
    const { accessToken } = (
      await http()
        .post('/auth/register')
        .send({ email: `pedido${++seq}@e2e.test`, password: 'senha-forte-1', name: 'Ana' })
        .expect(201)
    ).body as { accessToken: string };
    const api = as(accessToken);
    const addressId = (
      (await api.post('/me/addresses', ADDRESS).expect(201)).body as { id: string }
    ).id;
    return {
      ...api,
      addressId,
      cart: (variantId: string, quantity: number) =>
        api.put(`/me/cart/items/${variantId}`, { quantity }).expect(200),
      place: (expectedTotalCents: number, key: string = randomUUID(), address = addressId) =>
        api
          .post('/me/orders', { addressId: address, expectedTotalCents })
          .set('Idempotency-Key', key),
    };
  };
  type Customer = Awaited<ReturnType<typeof newCustomer>>;

  let products = 0;
  /** Variante publicada com este preço e estoque. */
  const newVariant = async (stock = 10, priceCents = 1000) => {
    const slug = `pedido-${++products}`;
    const product = (
      await admin()
        .post('/admin/products', {
          name: slug,
          slug,
          categoryId,
          options: [],
          variants: [{ sku: slug, priceCents, options: {} }],
        })
        .expect(201)
    ).body as { id: string; variants: { id: string }[] };
    await admin().post(`/admin/products/${product.id}/publish`).expect(200);
    const id = product.variants[0].id;
    if (stock > 0) {
      await admin()
        .post(`/admin/inventory/${id}/movements`, {
          type: 'RECEIPT',
          quantity: stock,
          reason: 'e2e',
        })
        .expect(201);
    }
    return { id, productId: product.id, sku: slug.toUpperCase() };
  };
  const level = async (variantId: string) =>
    (await admin().get(`/admin/inventory/${variantId}`).expect(200)).body as {
      onHand: number;
      reserved: number;
      available: number;
      movements: { type: string; delta: number }[];
    };
  /** Pedido de `quantity` unidades (R$ 10 cada, frete padrão de R$ 19,90). */
  const order = async (customer: Customer, variantId: string, quantity = 2) => {
    await customer.cart(variantId, quantity);
    return (await customer.place(quantity * 1000 + 1990).expect(201)).body as OrderBody;
  };
  /** Vence o prazo do pedido e da reserva dele, como se 30 min tivessem passado. */
  const expire = async (orderId: string) => {
    const past = new Date(Date.now() - 1000);
    await prisma.order.update({ where: { id: orderId }, data: { expiresAt: past } });
    await prisma.stockReservation.updateMany({
      where: { holder: `order:${orderId}` },
      data: { expiresAt: past },
    });
  };

  const categoryId = (
    (await admin().post('/admin/categories', { name: 'Pedidos' }).expect(201)).body as {
      id: string;
    }
  ).id;

  return { http, admin, newCustomer, newVariant, level, order, expire };
}

export type Shop = Awaited<ReturnType<typeof openShop>>;
export type Customer = Awaited<ReturnType<Shop['newCustomer']>>;
