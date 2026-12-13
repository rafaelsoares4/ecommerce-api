/**
 * RBAC por permissões: as rotas exigem permissões; os papéis são conjuntos delas.
 * Criar um papel novo (ex.: atendimento) não exige mudar nenhuma rota.
 */
export const PERMISSIONS = ['catalog:write'] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const ROLES = ['admin', 'customer'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  admin: PERMISSIONS,
  customer: [],
};

/** Quem fez a requisição, já autenticado. */
export interface Principal {
  /** `api-key`: credencial provisória de administração, até existir o módulo de auth. */
  kind: 'api-key' | 'user';
  id: string;
  permissions: readonly Permission[];
}

declare module 'fastify' {
  interface FastifyRequest {
    principal?: Principal;
  }
}
