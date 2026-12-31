import { Module } from '@nestjs/common';
import { systemClock } from '../../shared/application/ports';
import { Transactions } from '../../shared/database/transactions';
import { OrdersModule } from '../orders/orders.module';
import { ChargeRegistration } from './application/charge-registration';
import { OrderPayment } from './application/order-payment';
import { PaymentSettlement } from './application/payment-settlement';
import { CLOCK, PAYMENT_GATEWAY, PAYMENT_REPOSITORY, UNIT_OF_WORK } from './application/ports';
import { HttpPaymentGateway } from './infra/http-payment-gateway';
import { PaymentWebhookController } from './infra/payment-webhook.controller';
import { AdminPaymentsController, PaymentsController } from './infra/payments.controller';
import { PrismaPaymentRepository } from './infra/prisma-payment.repository';

/** Pagamentos (hexagonal): cobrança Pix, webhook do gateway, conciliação e reembolso. */
@Module({
  imports: [OrdersModule],
  controllers: [PaymentsController, AdminPaymentsController, PaymentWebhookController],
  providers: [
    OrderPayment,
    ChargeRegistration,
    PaymentSettlement,
    { provide: PAYMENT_REPOSITORY, useClass: PrismaPaymentRepository },
    { provide: PAYMENT_GATEWAY, useClass: HttpPaymentGateway },
    { provide: UNIT_OF_WORK, useExisting: Transactions },
    { provide: CLOCK, useValue: systemClock },
  ],
  // Fronteira do módulo: o job roda a conciliação.
  exports: [PaymentSettlement],
})
export class PaymentsModule {}
