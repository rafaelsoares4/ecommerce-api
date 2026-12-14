import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { CurrentPrincipal } from '../../../shared/auth/current-principal.decorator';
import type { Principal } from '../../../shared/auth/permissions';
import { Authenticated } from '../../../shared/auth/require-permissions.decorator';
import { IdParamDto } from '../../../shared/http/params';
import { AddressesService } from './addresses.service';
import { CreateAddressDto, UpdateAddressDto } from './dto/address.dto';

/** Endereços do próprio cliente. Endereço de outro cliente responde 404, como se não existisse. */
@Controller('me/addresses')
@Authenticated()
export class AddressesController {
  constructor(private readonly addresses: AddressesService) {}

  @Get()
  list(@CurrentPrincipal() { userId }: Principal) {
    return this.addresses.list(userId);
  }

  @Post()
  create(@CurrentPrincipal() { userId }: Principal, @Body() body: CreateAddressDto) {
    return this.addresses.create(userId, body);
  }

  @Patch(':id')
  update(
    @CurrentPrincipal() { userId }: Principal,
    @Param() { id }: IdParamDto,
    @Body() body: UpdateAddressDto,
  ) {
    return this.addresses.update(userId, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentPrincipal() { userId }: Principal, @Param() { id }: IdParamDto) {
    await this.addresses.remove(userId, id);
  }
}
