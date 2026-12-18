import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { CurrentPrincipal } from '../../../shared/auth/current-principal.decorator';
import type { Principal } from '../../../shared/auth/permissions';
import { RequirePermissions } from '../../../shared/auth/require-permissions.decorator';
import { StockLevels } from '../application/stock-levels';
import { RecordMovementDto, VariantIdParamDto } from './dto/inventory.dto';

/** Gestão do estoque: saldo, reservas no prazo e histórico de cada variante. */
@Controller('admin/inventory')
export class InventoryAdminController {
  constructor(private readonly levels: StockLevels) {}

  @Get(':variantId')
  @RequirePermissions('inventory:read')
  get(@Param() { variantId }: VariantIdParamDto) {
    return this.levels.get(variantId);
  }

  /** O autor vem do access token, nunca do corpo. */
  @Post(':variantId/movements')
  @RequirePermissions('inventory:read', 'inventory:write')
  record(
    @CurrentPrincipal() { userId }: Principal,
    @Param() { variantId }: VariantIdParamDto,
    @Body() body: RecordMovementDto,
  ) {
    return this.levels.record({ ...body, variantId, actorId: userId });
  }
}
