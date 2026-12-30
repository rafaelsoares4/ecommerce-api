import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { OrdersModule } from '../orders/orders.module';
import { MaintenanceJobs } from './maintenance.jobs';

/** Agendamento (BullMQ). Não tem regra de negócio: só chama casos de uso de outros módulos. */
@Module({
  imports: [InventoryModule, OrdersModule],
  providers: [MaintenanceJobs],
})
export class JobsModule {}
