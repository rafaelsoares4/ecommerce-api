import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { slugSchema } from '../../slug';

export const CreateCategorySchema = z.object({
  name: z.string().trim().min(1).max(100),
  /** Opcional: sem ele, o slug é gerado a partir do nome. */
  slug: slugSchema.optional(),
  parentId: z.uuid().optional(),
});
export class CreateCategoryDto extends createZodDto(CreateCategorySchema) {}

export const UpdateCategorySchema = z
  .object({ name: z.string().trim().min(1).max(100), slug: slugSchema })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'informe ao menos um campo');
export class UpdateCategoryDto extends createZodDto(UpdateCategorySchema) {}

export class IdParamDto extends createZodDto(z.object({ id: z.uuid() })) {}
