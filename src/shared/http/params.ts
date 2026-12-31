import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/** UUID em minúsculas, como o banco devolve: o id também vira texto, no endereço das fotos. */
export const idSchema = z.uuid().toLowerCase();

/** `:id` de rota: sempre um UUID (os ids do projeto são UUID v7). */
export class IdParamDto extends createZodDto(z.object({ id: idSchema })) {}
