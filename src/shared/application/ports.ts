/** Portas que todo módulo hexagonal usa. Cada módulo as liga à implementação no `*.module.ts`. */

/** Transação que pode atravessar módulos (ver shared/database/transactions.ts). */
export interface UnitOfWork {
  run<T>(work: () => Promise<T>): Promise<T>;
}

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

export const UNIT_OF_WORK = Symbol('UnitOfWork');
export const CLOCK = Symbol('Clock');
