import { createParamDecorator, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type { Principal } from './permissions';

/**
 * Quem fez a requisição, em rotas com @Authenticated ou @RequirePermissions. O dono de um
 * recurso sai sempre daqui, nunca do corpo ou da query.
 */
export const CurrentPrincipal = createParamDecorator(
  (_: unknown, context: ExecutionContext): Principal => {
    const { principal } = context.switchToHttp().getRequest<FastifyRequest>();
    // Os guards já barram anônimos; isto só protege uma rota que esqueceu o decorator de acesso.
    if (!principal) throw new UnauthorizedException('Autenticação necessária');
    return principal;
  },
);
