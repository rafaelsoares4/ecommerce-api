import { Injectable } from '@nestjs/common';
import { RateLimiter, type RateLimit } from '../../shared/cache/rate-limiter';
import { NotFoundError } from '../../shared/errors/application-errors';
import { ProductsService } from '../catalog/products/products.service';
import { StockReservations } from '../inventory/application/stock-reservations';
import { cartHolder } from '../inventory/inventory.module';
import {
  assertPurchasable,
  assertRoomForNewItem,
  buildCartView,
  type CartItemRow,
  type CartView,
} from './cart-rules';
import { CartRepository } from './cart.repository';

/**
 * Cada PUT reserva estoque e a resposta (200 ou 422) diz se a quantidade cabe. O limite por
 * cliente freia scripts que prendem estoque ou sondam o disponível (OWASP API6:2023); cobre
 * com folga quem monta um carrinho de 50 itens.
 */
export const CART_WRITE_LIMIT: RateLimit = {
  name: 'cart-write',
  max: 100,
  windowSeconds: 10 * 60,
  message: 'Muitas alterações no carrinho; tente de novo em alguns minutos',
};

@Injectable()
export class CartService {
  constructor(
    private readonly limiter: RateLimiter,
    private readonly cart: CartRepository,
    private readonly catalog: ProductsService,
    private readonly stock: StockReservations,
  ) {}

  /** Cliente sem carrinho vê um carrinho vazio. */
  async get(userId: string): Promise<CartView> {
    const rows = await this.cart.listItems(userId);
    const variants = await this.catalog.getVariantSnapshots(rows.map((row) => row.variantId));
    const held = await this.stock.activeOf(cartHolder(userId));
    return buildCartView(rows, variants, new Map(held.map((r) => [r.variantId, r])));
  }

  /**
   * Põe a variante no carrinho com esta quantidade e prende as unidades no estoque por 30 min
   * (idempotente: repetir dá o mesmo carrinho e renova a reserva, até 2 h seguidas). Item e
   * reserva gravam na mesma transação; sem estoque, nada muda e a resposta é 422. Acima de
   * 100 alterações em 10 min, 429 antes de tocar no banco.
   */
  async setItem(userId: string, variantId: string, quantity: number): Promise<CartView> {
    await this.limiter.hit(CART_WRITE_LIMIT, userId);
    // Conferido fora da transação, de propósito: se a variante for arquivada logo depois, o item
    // entra já indisponível, aparece com `available: false` e fica fora do total. Nada vaza.
    const variants = await this.catalog.getVariantSnapshots([variantId]);
    assertPurchasable(variants.get(variantId));

    // Ordem das travas: carrinho, depois o saldo da variante (sempre a mesma, sem deadlock).
    await this.cart.inTransaction(async (tx) => {
      if (!(await tx.lockOrCreate(userId))) {
        throw new NotFoundError('Esta conta não tem perfil de cliente');
      }
      if (!(await tx.hasItem(userId, variantId))) assertRoomForNewItem(await tx.countItems(userId));
      await this.stock.hold(cartHolder(userId), variantId, quantity);
      await tx.setItem(userId, variantId, quantity);
    });
    return this.get(userId);
  }

  /**
   * Para o checkout, dentro da transação dele: trava o carrinho e devolve os itens. As escritas
   * do mesmo cliente esperam o pedido terminar.
   */
  async lockForCheckout(userId: string): Promise<CartItemRow[]> {
    return (await this.cart.lock(userId)) ? this.cart.listItems(userId) : [];
  }

  /** Esvazia depois de o pedido assumir as reservas (por isso não as solta). */
  async emptyAfterOrder(userId: string): Promise<void> {
    await this.cart.clear(userId);
  }

  /** Tira o item e solta a reserva dele. Sem carrinho, não há item: 404. */
  async removeItem(userId: string, variantId: string): Promise<void> {
    await this.cart.inTransaction(async (tx) => {
      if (!(await tx.lock(userId)) || !(await tx.removeItem(userId, variantId))) {
        throw new NotFoundError('Item não está no carrinho');
      }
      await this.stock.release(cartHolder(userId), variantId);
    });
  }

  async clear(userId: string): Promise<void> {
    await this.cart.inTransaction(async (tx) => {
      if (!(await tx.lock(userId))) return;
      await tx.clear(userId);
      await this.stock.releaseAll(cartHolder(userId));
    });
  }
}
