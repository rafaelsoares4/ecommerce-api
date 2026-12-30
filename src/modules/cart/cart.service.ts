import { Injectable } from '@nestjs/common';
import { NotFoundError } from '../../shared/errors/application-errors';
import { ProductsService } from '../catalog/products/products.service';
import {
  assertPurchasable,
  assertRoomForNewItem,
  buildCartView,
  type CartView,
} from './cart-rules';
import { CartRepository } from './cart.repository';

@Injectable()
export class CartService {
  constructor(
    private readonly cart: CartRepository,
    private readonly catalog: ProductsService,
  ) {}

  /** Cliente sem carrinho vê um carrinho vazio. */
  async get(userId: string): Promise<CartView> {
    const rows = await this.cart.listItems(userId);
    const variants = await this.catalog.getVariantSnapshots(rows.map((row) => row.variantId));
    return buildCartView(rows, variants);
  }

  /** Põe a variante no carrinho com esta quantidade (idempotente: repetir dá o mesmo carrinho). */
  async setItem(userId: string, variantId: string, quantity: number): Promise<CartView> {
    // Conferido fora da transação, de propósito: se a variante for arquivada logo depois, o item
    // entra já indisponível, aparece com `available: false` e fica fora do total. Nada vaza.
    const variants = await this.catalog.getVariantSnapshots([variantId]);
    assertPurchasable(variants.get(variantId));

    await this.cart.inTransaction(async (tx) => {
      if (!(await tx.lockOrCreate(userId))) {
        throw new NotFoundError('Esta conta não tem perfil de cliente');
      }
      if (!(await tx.hasItem(userId, variantId))) assertRoomForNewItem(await tx.countItems(userId));
      await tx.setItem(userId, variantId, quantity);
    });
    return this.get(userId);
  }

  async removeItem(userId: string, variantId: string): Promise<void> {
    if (!(await this.cart.removeItem(userId, variantId))) {
      throw new NotFoundError('Item não está no carrinho');
    }
  }

  async clear(userId: string): Promise<void> {
    await this.cart.clear(userId);
  }
}
