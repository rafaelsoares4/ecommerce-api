import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from './prisma.service';

export type Db = PrismaService | Prisma.TransactionClient;

/**
 * Transação que atravessa módulos (a porta UnitOfWork do ARCHITECTURE.md). Quem chama `run`
 * dentro de uma transação já aberta entra nela, em vez de abrir outra: o carrinho grava o item
 * e o estoque grava a reserva na mesma transação, numa conexão só.
 *
 * Duas conexões por requisição (uma transação dentro da outra) esgotariam o pool com pedidos
 * simultâneos: cada requisição seguraria uma conexão esperando a segunda.
 */
@Injectable()
export class Transactions {
  private readonly current = new AsyncLocalStorage<Prisma.TransactionClient>();

  constructor(private readonly prisma: PrismaService) {}

  /** O cliente da transação em curso, ou o PrismaService fora de uma. Leia a cada consulta. */
  get client(): Db {
    return this.current.getStore() ?? this.prisma;
  }

  run<T>(work: () => Promise<T>): Promise<T> {
    if (this.current.getStore()) return work();
    return this.prisma.$transaction((tx) => this.current.run(tx, work));
  }
}
