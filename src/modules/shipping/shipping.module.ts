import { Module } from '@nestjs/common';
import { ShippingAdminController } from './shipping.controller';
import { ShippingRepository } from './shipping.repository';
import { ShippingService } from './shipping.service';

/** Frete (camadas): valor por UF, com padrão e frete grátis por subtotal. */
@Module({
  controllers: [ShippingAdminController],
  providers: [ShippingRepository, ShippingService],
  exports: [ShippingService],
})
export class ShippingModule {}
