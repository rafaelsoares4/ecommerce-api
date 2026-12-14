import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { z } from 'zod';
import { ROLES, type Role } from './permissions';

/** Duração do access token. Curta: o token não é revogado, só expira. */
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const TOKEN_ISSUER = 'ecommerce-api';
export const TOKEN_AUDIENCE = 'ecommerce-api';

/**
 * O jsonwebtoken só confere `exp` quando ele existe no token; aqui ele é obrigatório. `iss`, `aud`
 * e o algoritmo são conferidos pelo verifyOptions do módulo.
 */
const claimsSchema = z.object({
  sub: z.uuid(),
  exp: z.number(),
  role: z.enum(ROLES),
  typ: z.literal('access'),
});

export interface AccessClaims {
  userId: string;
  role: Role;
}

/**
 * Emite e confere access tokens (JWT HS256). Algoritmo, emissor, audiência e expiração são
 * fixados no JwtModule (AuthzModule): a verificação nunca aceita o algoritmo que o token pede.
 */
@Injectable()
export class AccessTokenService {
  constructor(private readonly jwt: JwtService) {}

  sign(claims: AccessClaims): Promise<string> {
    return this.jwt.signAsync({ role: claims.role, typ: 'access' }, { subject: claims.userId });
  }

  /** Devolve as claims, ou `null` para token inválido, expirado ou com formato inesperado. */
  async verify(token: string): Promise<AccessClaims | null> {
    try {
      const payload: unknown = await this.jwt.verifyAsync(token);
      const claims = claimsSchema.safeParse(payload);
      return claims.success ? { userId: claims.data.sub, role: claims.data.role } : null;
    } catch {
      return null;
    }
  }
}
