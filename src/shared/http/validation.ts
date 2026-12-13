import { BadRequestException } from '@nestjs/common';
import { createZodValidationPipe } from 'nestjs-zod';
import { ZodError } from 'zod';

/** Pipe global: corpo, query e params validados por DTOs Zod; erro 400 lista cada campo. */
export const AppValidationPipe = createZodValidationPipe({
  createValidationException: (error: unknown) =>
    new BadRequestException({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Dados inválidos',
      issues:
        error instanceof ZodError
          ? error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }))
          : [],
    }),
});
