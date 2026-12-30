import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client';
import type { Env } from '../config/env';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor(config: ConfigService<Env, true>) {
    super({
      adapter: new PrismaPg({
        connectionString: config.get('DATABASE_URL', { infer: true }),
        // O padrão do pg no Prisma 7 é 0: sem banco, a requisição esperaria por uma conexão
        // para sempre. Com o limite, ela falha em 5 s.
        connectionTimeoutMillis: 5_000,
        // Os padrões do Postgres são 0 (sem limite): uma query presa ou uma transação aberta e
        // esquecida seguraria a conexão e os locks para sempre. Valem por conexão, como a doc
        // do Postgres recomenda, em vez de no postgresql.conf.
        statement_timeout: 10_000,
        idle_in_transaction_session_timeout: 15_000,
      }),
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
