import type { AccountRecord } from '../customers.types';

/** O próprio usuário: conta e perfil completos (admin não tem perfil: `profile: null`). */
export function toMeView(account: AccountRecord) {
  return {
    id: account.id,
    email: account.email,
    role: account.role,
    profile: account.profile,
  };
}

/** Lista do admin: o mínimo para achar o cliente (sem CPF nem telefone, LGPD). */
export function toCustomerSummary(account: AccountRecord) {
  return {
    id: account.id,
    email: account.email,
    name: account.profile?.name ?? null,
    status: account.status,
    createdAt: account.createdAt,
  };
}

/** Detalhe do admin: inclui os dados de contato e o CPF. */
export function toCustomerDetail(account: AccountRecord) {
  return {
    ...toCustomerSummary(account),
    phone: account.profile?.phone ?? null,
    document: account.profile?.document ?? null,
  };
}
