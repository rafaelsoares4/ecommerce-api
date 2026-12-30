import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { CurrentPrincipal } from '../../../shared/auth/current-principal.decorator';
import type { Principal } from '../../../shared/auth/permissions';
import {
  Authenticated,
  RequirePermissions,
} from '../../../shared/auth/require-permissions.decorator';
import { IdempotencyKey } from '../../../shared/http/idempotency-key';
import { IdParamDto } from '../../../shared/http/params';
import { Checkout } from '../application/checkout';
import { OrderLifecycle } from '../application/order-lifecycle';
import { OrderQueries } from '../application/order-queries';
import {
  CheckoutQueryDto,
  ListOrdersQueryDto,
  ListOwnOrdersQueryDto,
  PlaceOrderDto,
} from './dto/orders.dto';

/** Checkout e pedidos do próprio cliente: o dono vem sempre do access token. */
@Controller('me')
@Authenticated()
export class OrdersController {
  constructor(
    private readonly checkout: Checkout,
    private readonly lifecycle: OrderLifecycle,
    private readonly queries: OrderQueries,
  ) {}

  @Get('checkout')
  preview(@CurrentPrincipal() { userId }: Principal, @Query() { addressId }: CheckoutQueryDto) {
    return this.checkout.preview(userId, addressId);
  }

  @Post('orders')
  async place(
    @CurrentPrincipal() { userId }: Principal,
    @IdempotencyKey() key: string,
    @Body() body: PlaceOrderDto,
  ) {
    const id = await this.checkout.place(userId, key, body);
    return this.queries.getOwn(userId, id);
  }

  @Get('orders')
  list(@CurrentPrincipal() { userId }: Principal, @Query() query: ListOwnOrdersQueryDto) {
    return this.queries.listOwn(userId, query);
  }

  @Get('orders/:id')
  get(@CurrentPrincipal() { userId }: Principal, @Param() { id }: IdParamDto) {
    return this.queries.getOwn(userId, id);
  }

  @Post('orders/:id/cancel')
  @HttpCode(200)
  async cancel(@CurrentPrincipal() { userId }: Principal, @Param() { id }: IdParamDto) {
    await this.lifecycle.cancelOwn(userId, id);
    return this.queries.getOwn(userId, id);
  }
}

@Controller('admin/orders')
@RequirePermissions('orders:read')
export class AdminOrdersController {
  constructor(
    private readonly lifecycle: OrderLifecycle,
    private readonly queries: OrderQueries,
  ) {}

  @Get()
  list(@Query() query: ListOrdersQueryDto) {
    return this.queries.list(query);
  }

  @Get(':id')
  get(@Param() { id }: IdParamDto) {
    return this.queries.get(id);
  }

  @Post(':id/ship')
  @HttpCode(200)
  @RequirePermissions('orders:read', 'orders:write')
  async ship(@CurrentPrincipal() { userId }: Principal, @Param() { id }: IdParamDto) {
    await this.lifecycle.ship(userId, id);
    return this.queries.get(id);
  }

  @Post(':id/deliver')
  @HttpCode(200)
  @RequirePermissions('orders:read', 'orders:write')
  async deliver(@CurrentPrincipal() { userId }: Principal, @Param() { id }: IdParamDto) {
    await this.lifecycle.deliver(userId, id);
    return this.queries.get(id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions('orders:read', 'orders:write')
  async cancel(@CurrentPrincipal() { userId }: Principal, @Param() { id }: IdParamDto) {
    await this.lifecycle.cancelByAdmin(userId, id);
    return this.queries.get(id);
  }
}
