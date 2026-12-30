import { Body, Controller, Delete, Get, HttpCode, Param, Put } from '@nestjs/common';
import { RequirePermissions } from '../../shared/auth/require-permissions.decorator';
import { SetShippingRateDto, StateParamDto } from './dto/shipping.dto';
import { ShippingService } from './shipping.service';

/** Tabela de frete por UF. */
@Controller('admin/shipping/rates')
export class ShippingAdminController {
  constructor(private readonly shipping: ShippingService) {}

  @Get()
  @RequirePermissions('shipping:read')
  list() {
    return this.shipping.list();
  }

  @Put(':state')
  @RequirePermissions('shipping:read', 'shipping:write')
  set(@Param() { state }: StateParamDto, @Body() { priceCents }: SetShippingRateDto) {
    return this.shipping.set(state, priceCents);
  }

  @Delete(':state')
  @HttpCode(204)
  @RequirePermissions('shipping:read', 'shipping:write')
  async remove(@Param() { state }: StateParamDto) {
    await this.shipping.remove(state);
  }
}
