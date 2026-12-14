import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { AccessTokenService } from './access-tokens';
import { ROLE_PERMISSIONS } from './permissions';
import { IGNORE_ACCESS_TOKEN_KEY } from './require-permissions.decorator';

/**
 * Autenticação: lê o `Authorization: Bearer <access token>` e preenche `request.principal`.
 * Só identifica; quem decide o acesso é o PermissionsGuard. Sem o header, segue anônimo (as
 * rotas públicas continuam abertas); com um token inválido ou expirado, 401 em qualquer rota,
 * para o cliente saber que precisa renovar em vez de seguir como anônimo.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly tokens: AccessTokenService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const ignore = this.reflector.getAllAndOverride<boolean | undefined>(IGNORE_ACCESS_TOKEN_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (ignore) return true;

    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const header = request.headers.authorization;
    if (header === undefined) return true;

    const match = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/i.exec(header);
    const claims = match ? await this.tokens.verify(match[1]) : null;
    if (!claims) throw new UnauthorizedException('Token de acesso inválido ou expirado');

    request.principal = {
      userId: claims.userId,
      role: claims.role,
      permissions: ROLE_PERMISSIONS[claims.role],
    };
    return true;
  }
}
