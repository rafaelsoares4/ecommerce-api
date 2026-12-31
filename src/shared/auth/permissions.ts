/**
 * RBAC por permissões: as rotas exigem permissões; os papéis são conjuntos delas.
 * Criar um papel novo (ex.: atendimento) não exige mudar nenhuma rota.
 */
export const PERMISSIONS = [
  'catalog:write',
  'customers:read',
  'customers:write',
  'inventory:read',
  'inventory:write',
  'orders:read',
  'orders:write',
  'payments:read',
  'shipping:read',
  'shipping:write',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Os mesmos valores do enum UserRole do banco. */
export const ROLES = ['ADMIN', 'CUSTOMER'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  ADMIN: PERMISSIONS,
  // O cliente só usa rotas que exigem login (@Authenticated) e só enxerga o que é dele.
  CUSTOMER: [],
};

/** Quem fez a requisição, já autenticado pelo access token. */
export interface Principal {
  userId: string;
  role: Role;
  /** Calculadas no servidor a partir do papel: mudar ROLE_PERMISSIONS vale na hora. */
  permissions: readonly Permission[];
}

declare module 'fastify' {
  interface FastifyRequest {
    principal?: Principal;
  }
}
