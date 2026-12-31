import { Injectable } from '@nestjs/common';
import { DomainError, NotFoundError } from '../../../shared/errors/application-errors';
import {
  AddressesRepository,
  type AddressInput,
  type AddressQueries,
} from './addresses.repository';

export const MAX_ADDRESSES = 10;

@Injectable()
export class AddressesService {
  constructor(private readonly addresses: AddressesRepository) {}

  async list(userId: string) {
    return { items: await this.addresses.list(userId) };
  }

  /** O primeiro endereço vira o padrão; marcar outro como padrão desmarca o anterior. */
  async create(userId: string, input: AddressInput) {
    const id = await this.addresses.inTransaction(async (tx) => {
      await this.lock(tx, userId);
      const count = await tx.count(userId);
      if (count >= MAX_ADDRESSES) {
        throw new DomainError(`Limite de ${MAX_ADDRESSES} endereços atingido`);
      }
      const isDefault = input.isDefault === true || count === 0;
      if (isDefault) await tx.clearDefault(userId);
      return tx.create(userId, { ...input, isDefault });
    });
    return this.get(userId, id);
  }

  async update(userId: string, id: string, input: Partial<AddressInput>) {
    await this.addresses.inTransaction(async (tx) => {
      await this.lock(tx, userId);
      if (!(await tx.find(userId, id))) throw new NotFoundError('Endereço não encontrado');
      if (input.isDefault === true) await tx.clearDefault(userId);
      await tx.update(userId, id, input);
    });
    return this.get(userId, id);
  }

  /** Apagar o endereço padrão deixa o cliente sem padrão até marcar outro. */
  async remove(userId: string, id: string): Promise<void> {
    await this.addresses.inTransaction(async (tx) => {
      await this.lock(tx, userId);
      if (!(await tx.remove(userId, id))) throw new NotFoundError('Endereço não encontrado');
    });
  }

  private async lock(tx: AddressQueries, userId: string): Promise<void> {
    if (!(await tx.lockProfile(userId))) {
      throw new NotFoundError('Esta conta não tem perfil de cliente');
    }
  }

  /** Endereço do próprio cliente; o de outro responde 404. */
  async get(userId: string, id: string) {
    const address = await this.addresses.find(userId, id);
    if (!address) throw new NotFoundError('Endereço não encontrado');
    return address;
  }
}
