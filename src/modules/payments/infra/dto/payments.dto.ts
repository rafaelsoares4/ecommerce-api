import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { PAYMENT_STATUSES } from '../../domain/payment';

export class ListPaymentsQueryDto extends createZodDto(
  z.strictObject({
    status: z.enum(PAYMENT_STATUSES).optional(),
    cursor: z.uuid().optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  }),
) {}

/** Corpo do webhook. Campo a mais é ignorado: o gateway pode acrescentar sem nos quebrar. */
export const webhookSchema = z.object({
  type: z.string().regex(/^[a-z_.]{1,60}$/),
  data: z.object({
    chargeId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
    reference: z.uuid(),
  }),
});
