import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { MAX_QUANTITY_PER_ITEM } from '../cart-rules';

/** O cliente manda só a quantidade; preço e total são do servidor. */
export class SetCartItemDto extends createZodDto(
  z.strictObject({ quantity: z.number().int().min(1).max(MAX_QUANTITY_PER_ITEM) }),
) {}

export class VariantIdParamDto extends createZodDto(z.object({ variantId: z.uuid() })) {}
