import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { CartController } from './cart.controller';
import { CartRepository } from './cart.repository';
import { CartService } from './cart.service';

/** Carrinho do cliente. Lê preço e disponibilidade do catálogo pelo ProductsService exportado. */
@Module({
  imports: [CatalogModule],
  controllers: [CartController],
  providers: [CartService, CartRepository],
})
export class CartModule {}
