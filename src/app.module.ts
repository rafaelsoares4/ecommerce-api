import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { AuthModule } from './modules/auth/auth.module';
import { CartModule } from './modules/cart/cart.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { CustomersModule } from './modules/customers/customers.module';
import { HealthModule } from './modules/health/health.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { JobsModule } from './modules/jobs/jobs.module';
import { OrdersModule } from './modules/orders/orders.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { ShippingModule } from './modules/shipping/shipping.module';
import { AuthzModule } from './shared/auth/auth.module';
import { RedisModule } from './shared/cache/redis.module';
import { validateEnv } from './shared/config/env';
import { DatabaseModule } from './shared/database/database.module';
import { ApplicationErrorFilter } from './shared/errors/application-error.filter';
import { AppValidationPipe } from './shared/http/validation';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnv }),
    DatabaseModule,
    RedisModule,
    AuthzModule,
    HealthModule,
    AuthModule,
    CustomersModule,
    InventoryModule,
    CatalogModule,
    CartModule,
    ShippingModule,
    OrdersModule,
    PaymentsModule,
    JobsModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: AppValidationPipe },
    { provide: APP_FILTER, useClass: ApplicationErrorFilter },
  ],
})
export class AppModule {}
