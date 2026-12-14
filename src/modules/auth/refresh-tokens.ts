import { createHash, randomBytes } from 'node:crypto';

/**
 * Regras do refresh token, em funções puras. O token é opaco (256 bits aleatórios); só o
 * SHA-256 dele vai para o banco, então um vazamento da tabela não entrega sessões.
 */

/** Vida máxima de uma sessão: a rotação não estende o prazo, ele vale desde o login. */
export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;

export function generateRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface StoredRefreshToken {
  revokedAt: Date | null;
  expiresAt: Date;
}

export type RefreshDecision = 'valid' | 'reused' | 'expired';

/**
 * Um token revogado que aparece de novo foi usado duas vezes: ou o cliente o vazou, ou alguém o
 * roubou. Nos dois casos a família inteira é revogada e todos os aparelhos fazem login de novo.
 */
export function decideRefresh(token: StoredRefreshToken, now: Date): RefreshDecision {
  if (token.revokedAt) return 'reused';
  if (token.expiresAt.getTime() <= now.getTime()) return 'expired';
  return 'valid';
}
