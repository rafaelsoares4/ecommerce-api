import { Body, Controller, Delete, Get, HttpCode, Param, Put } from '@nestjs/common';
import { CurrentPrincipal } from '../../shared/auth/current-principal.decorator';
import type { Principal } from '../../shared/auth/permissions';
import { Authenticated } from '../../shared/auth/require-permissions.decorator';
import { CartService } from './cart.service';
import { SetCartItemDto, VariantIdParamDto } from './dto/cart.dto';

/** Carrinho do próprio cliente: o dono vem sempre do access token, nunca da URL ou do corpo. */
@Controller('me/cart')
@Authenticated()
export class CartController {
  constructor(private readonly cart: CartService) {}

  @Get()
  get(@CurrentPrincipal() { userId }: Principal) {
    return this.cart.get(userId);
  }

  @Put('items/:variantId')
  setItem(
    @CurrentPrincipal() { userId }: Principal,
    @Param() { variantId }: VariantIdParamDto,
    @Body() { quantity }: SetCartItemDto,
  ) {
    return this.cart.setItem(userId, variantId, quantity);
  }

  @Delete('items/:variantId')
  @HttpCode(204)
  async removeItem(
    @CurrentPrincipal() { userId }: Principal,
    @Param() { variantId }: VariantIdParamDto,
  ) {
    await this.cart.removeItem(userId, variantId);
  }

  @Delete()
  @HttpCode(204)
  async clear(@CurrentPrincipal() { userId }: Principal) {
    await this.cart.clear(userId);
  }
}
