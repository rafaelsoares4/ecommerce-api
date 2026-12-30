import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { ORDER_STATUSES } from '../../domain/order';

export class CheckoutQueryDto extends createZodDto(z.strictObject({ addressId: z.uuid() })) {}

export class PlaceOrderDto extends createZodDto(
  z.strictObject({
    addressId: z.uuid(),
    expectedTotalCents: z.number().int().min(0),
  }),
) {}

const page = {
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
};

export class ListOwnOrdersQueryDto extends createZodDto(z.strictObject(page)) {}

export class ListOrdersQueryDto extends createZodDto(
  z.strictObject({ ...page, status: z.enum(ORDER_STATUSES).optional() }),
) {}
