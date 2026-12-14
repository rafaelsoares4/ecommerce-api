import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../../shared/database/prisma.service';

type Db = PrismaService | Prisma.TransactionClient;

export interface AddressInput {
  recipient: string;
  zipCode: string;
  street: string;
  number: string;
  complement?: string | null;
  district: string;
  city: string;
  state: string;
  isDefault?: boolean;
}

const addressSelect = {
  id: true,
  recipient: true,
  zipCode: true,
  street: true,
  number: true,
  complement: true,
  district: true,
  city: true,
  state: true,
  isDefault: true,
} satisfies Prisma.AddressSelect;

/** Endereços. Toda consulta filtra pelo dono (`userId`): o de outro cliente vira "não existe". */
export class AddressQueries {
  constructor(protected readonly db: Db) {}

  list(userId: string) {
    return this.db.address.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { id: 'asc' }],
      select: addressSelect,
    });
  }

  find(userId: string, id: string) {
    return this.db.address.findFirst({ where: { id, userId }, select: addressSelect });
  }

  count(userId: string): Promise<number> {
    return this.db.address.count({ where: { userId } });
  }

  async create(userId: string, input: AddressInput): Promise<string> {
    const row = await this.db.address.create({
      data: { ...input, userId },
      select: { id: true },
    });
    return row.id;
  }

  async update(userId: string, id: string, input: Partial<AddressInput>): Promise<void> {
    await this.db.address.updateMany({ where: { id, userId }, data: input });
  }

  async remove(userId: string, id: string): Promise<boolean> {
    const { count } = await this.db.address.deleteMany({ where: { id, userId } });
    return count === 1;
  }

  async clearDefault(userId: string): Promise<void> {
    await this.db.address.updateMany({
      where: { userId, isDefault: true },
      data: { isDefault: false },
    });
  }

  /**
   * Trava o perfil do cliente: serializa as escritas de endereço dele (teto de quantidade e
   * endereço padrão único). Devolve false se o usuário não tem perfil de cliente.
   */
  async lockProfile(userId: string): Promise<boolean> {
    const rows = await this.db.$queryRaw<{ user_id: string }[]>`
      SELECT user_id FROM customer_profiles WHERE user_id = ${userId}::uuid FOR NO KEY UPDATE`;
    return rows.length === 1;
  }
}

@Injectable()
export class AddressesRepository extends AddressQueries {
  constructor(private readonly prisma: PrismaService) {
    super(prisma);
  }

  inTransaction<T>(work: (tx: AddressQueries) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((tx) => work(new AddressQueries(tx)));
  }
}
