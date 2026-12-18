import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import {
  AdminCategoriesController,
  CategoriesController,
} from './categories/categories.controller';
import { CategoriesRepository } from './categories/categories.repository';
import { CategoriesService } from './categories/categories.service';
import {
  AdminProductsController,
  AdminVariantsController,
  ProductsController,
} from './products/products.controller';
import { ProductsRepository } from './products/products.repository';
import { ProductsService } from './products/products.service';

@Module({
  // A vitrine mostra a situação do estoque, lida pelo StockLevels exportado.
  imports: [InventoryModule],
  controllers: [
    CategoriesController,
    AdminCategoriesController,
    ProductsController,
    AdminProductsController,
    AdminVariantsController,
  ],
  providers: [CategoriesRepository, CategoriesService, ProductsRepository, ProductsService],
  // Fronteira do módulo: estoque, carrinho e pedidos vão consultar o catálogo por aqui.
  exports: [ProductsService],
})
export class CatalogModule {}

/** Tipo público do catálogo, usado por quem consome o ProductsService. */
export type { VariantSnapshot } from './products/products.types';
