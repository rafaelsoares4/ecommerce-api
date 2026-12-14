import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/** `:id` de rota: sempre um UUID (os ids do projeto são UUID v7). */
export class IdParamDto extends createZodDto(z.object({ id: z.uuid() })) {}
