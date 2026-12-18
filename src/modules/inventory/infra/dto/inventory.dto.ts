import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { MAX_MOVEMENT_QUANTITY } from '../../domain/stock';

/**
 * Entrada (RECEIPT) soma de 1 a 100.000; ajuste (ADJUSTMENT) soma ou subtrai, nunca zero.
 * O motivo é obrigatório: o histórico diz quem mexeu, quanto e por quê.
 */
export class RecordMovementDto extends createZodDto(
  z
    .strictObject({
      type: z.enum(['RECEIPT', 'ADJUSTMENT']),
      quantity: z.number().int().min(-MAX_MOVEMENT_QUANTITY).max(MAX_MOVEMENT_QUANTITY),
      reason: z.string().trim().min(1).max(200),
    })
    .refine((m) => (m.type === 'RECEIPT' ? m.quantity > 0 : m.quantity !== 0), {
      path: ['quantity'],
      error: 'entrada soma ao menos 1; ajuste não pode ser zero',
    }),
) {}

export class VariantIdParamDto extends createZodDto(z.object({ variantId: z.uuid() })) {}
