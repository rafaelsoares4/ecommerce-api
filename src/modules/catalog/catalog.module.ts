import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import {
  AdminCategoriesController,
  CategoriesController,
} from './categories/categories.controller';
import { CategoriesRepository } from './categories/categories.repository';
import { CategoriesService } from './categories/categories.service';
import { ImageProcessor } from './images/image-processor';
import { ImageStorage } from './images/image-storage';
import { AdminImagesController, AdminProductImagesController } from './images/images.controller';
import { ImagesService } from './images/images.service';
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
    AdminProductImagesController,
    AdminImagesController,
  ],
  providers: [
    CategoriesRepository,
    CategoriesService,
    ProductsRepository,
    ProductsService,
    ImageProcessor,
    ImageStorage,
    ImagesService,
  ],
  // Fronteira do módulo: estoque, carrinho e pedidos consultam o catálogo pelo ProductsService; o
  // CategoriesService é para o script de produtos de exemplo (`src/cli`).
  exports: [ProductsService, CategoriesService],
})
export class CatalogModule {}

/** Tipo público do catálogo, usado por quem consome o ProductsService. */
export type { VariantSnapshot } from './products/products.types';
