import { Module } from '@nestjs/common';
import { Transactions } from '../../shared/database/transactions';
import { CLOCK, INVENTORY_REPOSITORY, UNIT_OF_WORK, type Clock } from './application/ports';
import { StockLevels } from './application/stock-levels';
import { StockReservations } from './application/stock-reservations';
import { InventoryAdminController } from './infra/inventory-admin.controller';
import { PrismaInventoryRepository } from './infra/prisma-inventory.repository';

const systemClock: Clock = { now: () => new Date() };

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
  // Fronteira do módulo: o catálogo lê a situação do estoque, o carrinho reserva.
  exports: [StockLevels, StockReservations],
})
export class InventoryModule {}

/** Tipos públicos do estoque, para quem consome os casos de uso exportados. */
export type { StockStatus } from './domain/stock';
export { cartHolder } from './domain/stock';
