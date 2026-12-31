import { SetMetadata } from '@nestjs/common';
import type { Permission } from './permissions';

export const PERMISSIONS_KEY = 'requiredPermissions';
export const AUTHENTICATED_KEY = 'authenticated';
export const IGNORE_ACCESS_TOKEN_KEY = 'ignoreAccessToken';

/** A rota (ou o controller) só atende quem tem todas as permissões listadas. */
export const RequirePermissions = (...permissions: Permission[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);

/** A rota (ou o controller) exige login, sem permissão específica: as rotas `/me` do cliente. */
export const Authenticated = () => SetMetadata(AUTHENTICATED_KEY, true);

/**
 * A rota não lê o access token: um token vencido no header não atrapalha. Só para as rotas de
 * `/auth`, que existem justamente para obter ou renovar tokens, e para webhooks, que têm a
 * própria autenticação.
 */
export const IgnoreAccessToken = () => SetMetadata(IGNORE_ACCESS_TOKEN_KEY, true);
