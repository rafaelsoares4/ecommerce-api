import { Injectable } from '@nestjs/common';
import { RateLimiter, type RateLimit } from '../../../shared/cache/rate-limiter';
import { uniqueViolation } from '../../../shared/database/prisma-errors';
import { ConflictError, NotFoundError } from '../../../shared/errors/application-errors';
import { AuthService } from '../../auth/auth.service';
import type { CustomerStatus, ProfileRecord } from '../customers.types';
import { ProfilesRepository } from './profiles.repository';
import { toCustomerDetail, toCustomerSummary, toMeView } from './profiles.views';

/**
 * O 409 de CPF repetido diz que aquele CPF é cliente da loja (dado pessoal, LGPD). O limite
 * impede usar o PATCH /me como oráculo para testar CPFs em massa.
 */
export const DOCUMENT_CHANGE_LIMIT: RateLimit = {
  name: 'profile-document',
  max: 5,
  windowSeconds: 60 * 60,
  message: 'Muitas alterações de CPF; tente de novo mais tarde',
};

@Injectable()
export class ProfilesService {
  constructor(
    private readonly profiles: ProfilesRepository,
    private readonly auth: AuthService,
    private readonly limiter: RateLimiter,
  ) {}

  // ---- o próprio cliente ---------------------------------------------------------------------

  async getMe(userId: string) {
    const account = await this.profiles.findAccount(userId);
    // Token válido de uma conta que não existe mais: trata como não encontrada.
    if (!account) throw new NotFoundError('Conta não encontrada');
    return toMeView(account);
  }

  async updateMe(userId: string, input: Partial<ProfileRecord>) {
    const account = await this.profiles.findAccount(userId);
    if (!account?.profile) throw new NotFoundError('Esta conta não tem perfil de cliente');
    if (input.document) await this.limiter.hit(DOCUMENT_CHANGE_LIMIT, userId);
    try {
      await this.profiles.updateProfile(userId, input);
    } catch (error) {
      if (uniqueViolation(error) === 'customer_profiles_document_key') {
        throw new ConflictError('Esse CPF já está em outra conta');
      }
      throw error;
    }
    return this.getMe(userId);
  }

  // ---- gestão --------------------------------------------------------------------------------

  async list(query: { cursor?: string; limit: number }) {
    const page = await this.profiles.listCustomers(query);
    return { items: page.items.map(toCustomerSummary), nextCursor: page.nextCursor };
  }

  async get(id: string) {
    return toCustomerDetail(await this.mustFindCustomer(id));
  }

  /** Desativar encerra todas as sessões do cliente (o access token em uso expira em até 15 min). */
  async setStatus(id: string, status: CustomerStatus) {
    await this.mustFindCustomer(id);
    await this.auth.setUserStatus(id, status);
    return this.get(id);
  }

  private async mustFindCustomer(id: string) {
    const customer = await this.profiles.findCustomer(id);
    if (!customer) throw new NotFoundError('Cliente não encontrado');
    return customer;
  }
}
