import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { idSchema } from '../../../../shared/http/params';
import { MAX_IMAGES_PER_PRODUCT } from '../image-rules';

/** Texto alternativo: obrigatório, para leitor de tela e para quando a foto não carrega. */
const altSchema = z.string().trim().min(1).max(200);
const optionTextSchema = z.string().trim().min(1).max(50);

/** O corpo do envio é o arquivo; o resto vem na query: `?alt=...&option=Cor&value=Azul`. */
export class UploadImageQueryDto extends createZodDto(
  z
    .strictObject({
      alt: altSchema,
      option: optionTextSchema.optional(),
      value: optionTextSchema.optional(),
    })
    .refine((q) => (q.option === undefined) === (q.value === undefined), {
      error: 'informe option e value juntos',
    }),
) {}

export class UpdateImageDto extends createZodDto(
  z
    .strictObject({
      alt: altSchema.optional(),
      /** null: a foto passa a valer para o produto todo. */
      option: z.strictObject({ name: optionTextSchema, value: optionTextSchema }).nullish(),
    })
    .refine((v) => v.alt !== undefined || v.option !== undefined, 'informe ao menos um campo'),
) {}

export class ReorderImagesDto extends createZodDto(
  z.strictObject({ imageIds: z.array(idSchema).min(1).max(MAX_IMAGES_PER_PRODUCT) }),
) {}
