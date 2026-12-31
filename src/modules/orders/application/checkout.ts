import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { RateLimiter, type RateLimit } from '../../../shared/cache/rate-limiter';
import { ConflictError, DomainError } from '../../../shared/errors/application-errors';
import { Money } from '../../../shared/money/money';
import type { CartItemRow, CartView } from '../../cart/cart.module';
import { CartService } from '../../cart/cart.service';
import { AddressesService } from '../../customers/addresses/addresses.service';
import { StockReservations } from '../../inventory/application/stock-reservations';
import { cartHolder, orderHolder } from '../../inventory/inventory.module';
import { ShippingService } from '../../shipping/shipping.service';
import { assertRoomForOrder, paymentDeadline } from '../domain/order';
import {
  CLOCK,
  ORDER_REPOSITORY,
  UNIT_OF_WORK,
  type Clock,
  type OrderAddress,
  type OrderItem,
  type OrderRepository,
  type UnitOfWork,
} from './ports';

export interface PlaceOrderInput {
  addressId: string;
  /** Total que o cliente viu na prévia: se mudou, nada é criado. */
  expectedTotalCents: number;
}

/** Cada pedido prende estoque por 30 min; o limite freia quem cria e cancela em série. */
export const CHECKOUT_LIMIT: RateLimit = {
  name: 'checkout',
  max: 20,
  windowSeconds: 60 * 60,
  message: 'Muitas tentativas de fechar pedido; tente de novo mais tarde',
};

@Injectable()
export class Checkout {
  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orders: OrderRepository,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly cart: CartService,
    private readonly addresses: AddressesService,
    private readonly shipping: ShippingService,
    private readonly stock: StockReservations,
    private readonly limiter: RateLimiter,
  ) {}

  /** O que o pedido custaria agora, com o frete do endereço. Não grava nada. */
  async preview(userId: string, addressId: string) {
    const { cart, shippingCents, totalCents } = await this.price(userId, addressId);
    return { ...cart, shippingCents, totalCents };
  }

  /**
   * Transforma o carrinho em pedido e devolve o id. Repetir a chamada com a mesma chave devolve
   * o mesmo pedido, inclusive com envios simultâneos: a trava do carrinho os põe em fila e a
   * chave é conferida de novo depois dela.
   */
  async place(userId: string, key: string, input: PlaceOrderInput): Promise<string> {
    const requestHash = hashRequest(input);
    const replayed = await this.replay(userId, key, requestHash);
    if (replayed) return replayed;
    await this.limiter.hit(CHECKOUT_LIMIT, userId);

    // Preço, endereço e frete são lidos antes da transação, para ela não abrir uma segunda
    // conexão. O que vale é o total que o cliente confirmou, conferido abaixo.
    const quote = await this.price(userId, input.addressId);

    // Ordem das travas: carrinho, saldos (por variante), reservas.
    return this.uow.run(async () => {
      const rows = await this.cart.lockForCheckout(userId);
      const first = await this.replay(userId, key, requestHash);
      if (first) return first;

      const items = orderItems(quote.cart);
      if (!sameItems(rows, items)) {
        throw new ConflictError('O carrinho mudou; confira o pedido e tente de novo');
      }
      if (quote.totalCents !== input.expectedTotalCents) {
        throw new ConflictError('O total mudou; confira o pedido e tente de novo');
      }
      const now = this.clock.now();
      assertRoomForOrder(await this.orders.countPending(userId, now));

      const expiresAt = paymentDeadline(now);
      const id = await this.orders.insert({
        userId,
        subtotalCents: quote.cart.subtotalCents,
        shippingCents: quote.shippingCents,
        totalCents: quote.totalCents,
        address: quote.address,
        items,
        expiresAt,
        idempotencyKey: key,
        requestHash,
      });
      await this.stock.transfer(cartHolder(userId), orderHolder(id), items, expiresAt);
      await this.cart.emptyAfterOrder(userId);
      return id;
    });
  }

  private async price(userId: string, addressId: string) {
    const address = snapshot(await this.addresses.get(userId, addressId));
    const cart = await this.cart.get(userId);
    const subtotal = Money.fromCents(cart.subtotalCents);
    const shipping = await this.shipping.quote(address.state, subtotal);
    return {
      cart,
      address,
      shippingCents: shipping.cents,
      totalCents: subtotal.add(shipping).cents,
    };
  }

  private async replay(userId: string, key: string, requestHash: string): Promise<string | null> {
    const previous = await this.orders.findByKey(userId, key);
    if (!previous) return null;
    if (previous.requestHash !== requestHash) {
      throw new DomainError('Esta Idempotency-Key já foi usada com outros dados');
    }
    return previous.id;
  }
}

function hashRequest({ addressId, expectedTotalCents }: PlaceOrderInput): string {
  return createHash('sha256').update(`${addressId}|${expectedTotalCents}`).digest('hex');
}

/** Só os campos da entrega: o id e a marca de padrão são do cadastro, não do pedido. */
function snapshot(address: OrderAddress): OrderAddress {
  return {
    recipient: address.recipient,
    zipCode: address.zipCode,
    street: address.street,
    number: address.number,
    complement: address.complement,
    district: address.district,
    city: address.city,
    state: address.state,
  };
}

/** Cópia do carrinho para o pedido. Vazio ou com item fora de venda não vira pedido. */
function orderItems(cart: CartView): OrderItem[] {
  if (cart.items.length === 0) throw new DomainError('O carrinho está vazio');
  return cart.items.map((item) => {
    if (item.unitPriceCents === null) {
      throw new DomainError('Há itens indisponíveis no carrinho; remova-os para fechar o pedido');
    }
    return {
      variantId: item.variantId,
      sku: item.sku,
      productName: item.productName,
      selection: item.selection,
      unitPriceCents: item.unitPriceCents,
      quantity: item.quantity,
    };
  });
}

function sameItems(rows: CartItemRow[], items: OrderItem[]): boolean {
  const quantities = new Map(rows.map((row) => [row.variantId, row.quantity]));
  return (
    quantities.size === items.length &&
    items.every((item) => quantities.get(item.variantId) === item.quantity)
  );
}
