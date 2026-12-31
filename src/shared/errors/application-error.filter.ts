import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  ApplicationError,
  ConflictError,
  DomainError,
  NotFoundError,
  TooManyRequestsError,
  UnauthorizedError,
  UnavailableError,
} from './application-errors';

const STATUS: ReadonlyArray<[new (...args: never[]) => ApplicationError, HttpStatus, string]> = [
  [UnauthorizedError, HttpStatus.UNAUTHORIZED, 'Unauthorized'],
  [TooManyRequestsError, HttpStatus.TOO_MANY_REQUESTS, 'Too Many Requests'],
  [UnavailableError, HttpStatus.SERVICE_UNAVAILABLE, 'Service Unavailable'],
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
    const reply = host.switchToHttp().getResponse<FastifyReply>();
    if (error instanceof TooManyRequestsError) {
      void reply.header('Retry-After', String(error.retryAfterSeconds));
    }
    void reply.status(status).send({ statusCode: status, error: label, message: error.message });
  }
}
