import { ZodError } from 'zod';

/** Tira caracteres de controle: o texto vem do modelo e vai para o terminal. */
export const clean = (value: string) =>
  // eslint-disable-next-line no-control-regex
  value.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '');

/** O erro pode trazer texto do modelo; o do Zod viria como JSON. */
export function errorText(error: unknown): string {
  if (error instanceof ZodError) {
    return clean(
      error.issues.map((issue) => `${issue.message} (${issue.path.join('.')})`).join('; '),
    );
  }
  return clean(error instanceof Error ? error.message : String(error));
}
