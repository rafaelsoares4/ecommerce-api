import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { CurrentPrincipal } from '../../../shared/auth/current-principal.decorator';
import type { Principal } from '../../../shared/auth/permissions';
import {
  Authenticated,
  RequirePermissions,
} from '../../../shared/auth/require-permissions.decorator';
import { IdParamDto } from '../../../shared/http/params';
import { OrderPayment } from '../application/order-payment';
import { ListPaymentsQueryDto } from './dto/payments.dto';

/** Pagamento do pedido do próprio cliente: o dono vem sempre do access token. */
@Controller('me/orders/:id/payment')
@Authenticated()
export class PaymentsController {
  constructor(private readonly payment: OrderPayment) {}

  /** 200 e não 201: repetir devolve a mesma cobrança. */
  @Post()
  @HttpCode(200)
  start(@CurrentPrincipal() { userId }: Principal, @Param() { id }: IdParamDto) {
    return this.payment.start(userId, id);
  }

  @Get()
  get(@CurrentPrincipal() { userId }: Principal, @Param() { id }: IdParamDto) {
    return this.payment.getOwn(userId, id);
  }
}

@Controller('admin/payments')
@RequirePermissions('payments:read')
export class AdminPaymentsController {
  constructor(private readonly payment: OrderPayment) {}

  @Get()
  list(@Query() query: ListPaymentsQueryDto) {
    return this.payment.list(query);
  }
}
