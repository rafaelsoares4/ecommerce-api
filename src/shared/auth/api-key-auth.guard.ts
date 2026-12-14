import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { Env } from '../config/env';
import { ROLE_PERMISSIONS } from './permissions';

export const API_KEY_HEADER = 'x-api-key';

/**
 * Autenticação PROVISÓRIA: quem envia a chave de administração recebe as permissões do papel
 * admin. Só identifica; quem decide o acesso é o PermissionsGuard. Quando o módulo de auth
 * existir, este guard dá lugar a um que lê o usuário do JWT, sem mudar nenhuma rota.
 */
@Injectable()
export class ApiKeyAuthGuard implements CanActivate {
  private readonly expected: Buffer;

  constructor(config: ConfigService<Env, true>) {
    this.expected = digest(config.get('ADMIN_API_KEY', { infer: true }));
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const provided = request.headers[API_KEY_HEADER];
    if (provided === undefined) return true;

    // Compara resumos de tamanho fixo em tempo constante: não vaza o tamanho nem o conteúdo da chave.
    if (typeof provided !== 'string' || !timingSafeEqual(digest(provided), this.expected)) {
      throw new UnauthorizedException('Chave de API inválida');
    }
    request.principal = {
      kind: 'api-key',
      id: 'admin-api-key',
      permissions: ROLE_PERMISSIONS.admin,
    };
    return true;
  }
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}
