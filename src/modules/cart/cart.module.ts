import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { InventoryModule } from '../inventory/inventory.module';
import { CartController } from './cart.controller';
import { CartRepository } from './cart.repository';
import { CartService } from './cart.service';

/**
 * Carrinho do cliente. Lê preço e disponibilidade do catálogo pelo ProductsService exportado e
 * reserva estoque pelo StockReservations, na mesma transação do item.
 */
@Module({
  imports: [CatalogModule, InventoryModule],
  controllers: [CartController],
  providers: [CartService, CartRepository],
})
export class CartModule {}
