import { Module } from '@nestjs/common';
import { systemClock } from '../../shared/application/ports';
import { Transactions } from '../../shared/database/transactions';
import { CartModule } from '../cart/cart.module';
import { CustomersModule } from '../customers/customers.module';
import { InventoryModule } from '../inventory/inventory.module';
import { ShippingModule } from '../shipping/shipping.module';
import { Checkout } from './application/checkout';
import { OrderLifecycle } from './application/order-lifecycle';
import { OrderQueries } from './application/order-queries';
import { CLOCK, ORDER_REPOSITORY, UNIT_OF_WORK } from './application/ports';
import { AdminOrdersController, OrdersController } from './infra/orders.controller';
import { PrismaOrderRepository } from './infra/prisma-order.repository';

/** Pedidos (hexagonal): checkout, ciclo do pedido e consultas. */
@Module({
  imports: [CartModule, CustomersModule, InventoryModule, ShippingModule],
  controllers: [OrdersController, AdminOrdersController],
  providers: [
    Checkout,
    OrderLifecycle,
    OrderQueries,
    { provide: ORDER_REPOSITORY, useClass: PrismaOrderRepository },
    { provide: UNIT_OF_WORK, useExisting: Transactions },
    { provide: CLOCK, useValue: systemClock },
  ],
  // Fronteira do módulo: pagamentos confirma o pedido; o job cancela os vencidos.
  exports: [OrderLifecycle],
})
export class OrdersModule {}
