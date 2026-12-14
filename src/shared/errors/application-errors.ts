/**
 * Erros de regra de negócio. Não dependem do Nest: o ApplicationErrorFilter
 * os converte em respostas HTTP na borda.
 */
export abstract class ApplicationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** A operação viola uma regra de negócio (HTTP 422). */
export class DomainError extends ApplicationError {}

/** O recurso não existe ou não está visível para quem pediu (HTTP 404). */
export class NotFoundError extends ApplicationError {}

/** A operação conflita com um dado que já existe, como um slug ou SKU repetido (HTTP 409). */
export class ConflictError extends ApplicationError {}
