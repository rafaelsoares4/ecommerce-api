import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { UFS } from '../../../shared/address/ufs';
import { MAX_SHIPPING_CENTS } from '../shipping-rules';

export class StateParamDto extends createZodDto(
  z.object({
    state: z
      .string()
      .toUpperCase()
      .pipe(z.enum(UFS, { error: 'UF inválida' })),
  }),
) {}

export class SetShippingRateDto extends createZodDto(
  z.strictObject({ priceCents: z.number().int().min(0).max(MAX_SHIPPING_CENTS) }),
) {}
