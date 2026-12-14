import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import type { Permission } from './permissions';
import { AUTHENTICATED_KEY, PERMISSIONS_KEY } from './require-permissions.decorator';

/** Autorização: confere as permissões de quem pediu contra as que a rota exige. */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    const required =
      this.reflector.getAllAndOverride<Permission[] | undefined>(PERMISSIONS_KEY, targets) ?? [];
    const authenticated =
      this.reflector.getAllAndOverride<boolean | undefined>(AUTHENTICATED_KEY, targets) ?? false;
    if (!required.length && !authenticated) return true;

    const { principal } = context.switchToHttp().getRequest<FastifyRequest>();
    if (!principal) throw new UnauthorizedException('Autenticação necessária');

    const missing = required.filter((p) => !principal.permissions.includes(p));
    if (missing.length) throw new ForbiddenException(`Permissão necessária: ${missing.join(', ')}`);
    return true;
  }
}
