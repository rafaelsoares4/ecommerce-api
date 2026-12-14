import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../../shared/database/prisma.service';
import type { AccountRecord, Page, ProfileRecord } from '../customers.types';

/**
 * Perfis de cliente (tabela do módulo customers). Lê a conta (`users`, do módulo auth) pela
 * relação, só para exibir; mudanças na conta passam pelo AuthService.
 */
const accountSelect = {
  id: true,
  email: true,
  role: true,
  status: true,
  createdAt: true,
  profile: { select: { name: true, phone: true, document: true } },
} satisfies Prisma.UserSelect;

@Injectable()
export class ProfilesRepository {
  constructor(private readonly prisma: PrismaService) {}

  findAccount(userId: string): Promise<AccountRecord | null> {
    return this.prisma.user.findUnique({ where: { id: userId }, select: accountSelect });
  }

  /** Só clientes: um admin não aparece nem é alterado pelas rotas de clientes. */
  findCustomer(userId: string): Promise<AccountRecord | null> {
    return this.prisma.user.findFirst({
      where: { id: userId, role: 'CUSTOMER' },
      select: accountSelect,
    });
  }

  async listCustomers(query: { cursor?: string; limit: number }): Promise<Page<AccountRecord>> {
    const rows = await this.prisma.user.findMany({
      where: { role: 'CUSTOMER', ...(query.cursor ? { id: { lt: query.cursor } } : {}) },
      orderBy: { id: 'desc' },
      take: query.limit + 1,
      select: accountSelect,
    });
    const items = rows.slice(0, query.limit);
    return {
      items,
      nextCursor: rows.length > query.limit ? items[items.length - 1].id : null,
    };
  }

  async updateProfile(userId: string, data: Partial<ProfileRecord>): Promise<void> {
    await this.prisma.customerProfile.update({ where: { userId }, data });
  }
}
