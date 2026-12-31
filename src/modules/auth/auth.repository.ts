import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../shared/database/prisma.service';
import type { Role } from '../../shared/auth/permissions';
import type { UserCredentials, UserStatus } from './auth.types';

type Db = PrismaService | Prisma.TransactionClient;

const credentialsSelect = {
  id: true,
  role: true,
  status: true,
  passwordHash: true,
} satisfies Prisma.UserSelect;

/** Usuários e refresh tokens (o módulo de auth é o dono dessas tabelas). */
export class AuthQueries {
  constructor(protected readonly db: Db) {}

  findByEmail(email: string): Promise<UserCredentials | null> {
    return this.db.user.findUnique({ where: { email }, select: credentialsSelect });
  }

  findById(id: string): Promise<UserCredentials | null> {
    return this.db.user.findUnique({ where: { id }, select: credentialsSelect });
  }

  /** O admin ativo mais antigo. */
  async findActiveAdminId(): Promise<string | null> {
    const admin = await this.db.user.findFirst({
      where: { role: 'ADMIN', status: 'ACTIVE' },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    return admin?.id ?? null;
  }

  /**
   * Cria o usuário; o cliente ganha o perfil na mesma escrita aninhada (atômica). É a única
   * escrita do auth numa tabela do módulo customers (ver ARCHITECTURE.md).
   */
  async createUser(input: {
    email: string;
    passwordHash: string;
    role: Role;
    profileName?: string;
  }): Promise<string> {
    const user = await this.db.user.create({
      data: {
        email: input.email,
        passwordHash: input.passwordHash,
        role: input.role,
        profile: input.profileName ? { create: { name: input.profileName } } : undefined,
      },
      select: { id: true },
    });
    return user.id;
  }

  async setStatus(userId: string, status: UserStatus): Promise<void> {
    await this.db.user.update({ where: { id: userId }, data: { status } });
  }

  async insertRefreshToken(token: {
    userId: string;
    familyId?: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<void> {
    await this.db.refreshToken.create({
      data: { ...token, familyId: token.familyId ?? randomUUID() },
    });
  }

  findRefreshToken(tokenHash: string) {
    return this.db.refreshToken.findUnique({
      where: { tokenHash },
      select: { id: true, userId: true, familyId: true, expiresAt: true, revokedAt: true },
    });
  }

  /**
   * Marca o token como usado só se ele ainda não foi: o UPDATE condicional é atômico, então
   * duas renovações simultâneas com o mesmo token não geram duas sessões.
   */
  async consumeRefreshToken(id: string, now: Date): Promise<boolean> {
    const { count } = await this.db.refreshToken.updateMany({
      where: { id, revokedAt: null, expiresAt: { gt: now } },
      data: { revokedAt: now },
    });
    return count === 1;
  }

  async revokeFamily(familyId: string, now: Date): Promise<void> {
    await this.db.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: now },
    });
  }

  async revokeAllForUser(userId: string, now: Date): Promise<void> {
    await this.db.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });
  }
}

@Injectable()
export class AuthRepository extends AuthQueries {
  constructor(private readonly prisma: PrismaService) {
    super(prisma);
  }

  inTransaction<T>(work: (tx: AuthQueries) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((tx) => work(new AuthQueries(tx)));
  }
}
