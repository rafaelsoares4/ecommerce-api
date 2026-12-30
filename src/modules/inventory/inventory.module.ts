import { Module } from '@nestjs/common';
import { systemClock } from '../../shared/application/ports';
import { Transactions } from '../../shared/database/transactions';
import { CLOCK, INVENTORY_REPOSITORY, UNIT_OF_WORK } from './application/ports';
import { StockLevels } from './application/stock-levels';
import { StockReservations } from './application/stock-reservations';
import { InventoryAdminController } from './infra/inventory-admin.controller';
import { PrismaInventoryRepository } from './infra/prisma-inventory.repository';

/**
 * Estoque (hexagonal): domínio puro em `domain/`, casos de uso e portas em `application/`,
 * Prisma e HTTP em `infra/`. Aqui cada porta é ligada à sua implementação.
 */
@Module({
  controllers: [InventoryAdminController],
  providers: [
    StockLevels,
    StockReservations,
    { provide: INVENTORY_REPOSITORY, useClass: PrismaInventoryRepository },
    { provide: UNIT_OF_WORK, useExisting: Transactions },
    { provide: CLOCK, useValue: systemClock },
  ],
  // Fronteira do módulo: o catálogo lê a situação do estoque, o carrinho reserva, o
  // pedido assume a reserva, dá baixa e devolve.
  exports: [StockLevels, StockReservations],
})
export class InventoryModule {}

/** Tipos públicos do estoque, para quem consome os casos de uso exportados. */
export type { StockStatus } from './domain/stock';
export { cartHolder, InsufficientStockError, orderHolder } from './domain/stock';
