import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { ApplicationError, ConflictError, DomainError, NotFoundError } from './application-errors';

const STATUS: ReadonlyArray<[new (...args: never[]) => ApplicationError, HttpStatus, string]> = [
  [NotFoundError, HttpStatus.NOT_FOUND, 'Not Found'],
  [ConflictError, HttpStatus.CONFLICT, 'Conflict'],
  [DomainError, HttpStatus.UNPROCESSABLE_ENTITY, 'Unprocessable Entity'],
];

@Catch(ApplicationError)
export class ApplicationErrorFilter implements ExceptionFilter<ApplicationError> {
  catch(error: ApplicationError, host: ArgumentsHost): void {
    const [, status, label] = STATUS.find(([type]) => error instanceof type) ?? [
      DomainError,
      HttpStatus.UNPROCESSABLE_ENTITY,
      'Unprocessable Entity',
    ];
    void host
      .switchToHttp()
      .getResponse<FastifyReply>()
      .status(status)
      .send({ statusCode: status, error: label, message: error.message });
  }
}
