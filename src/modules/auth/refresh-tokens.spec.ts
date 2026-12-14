import { decideRefresh, generateRefreshToken, hashRefreshToken } from './refresh-tokens';

describe('refresh tokens', () => {
  const now = new Date('2026-12-14T12:00:00Z');
  const later = new Date('2026-12-15T12:00:00Z');

  it('gera 256 bits aleatórios em base64url', () => {
    const token = generateRefreshToken();

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateRefreshToken()).not.toBe(token);
  });

  it('o hash é determinístico e não contém o token', () => {
    const token = generateRefreshToken();

    expect(hashRefreshToken(token)).toBe(hashRefreshToken(token));
    expect(hashRefreshToken(token)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('válido enquanto não revogado e não expirado', () => {
    expect(decideRefresh({ revokedAt: null, expiresAt: later }, now)).toBe('valid');
  });

  it('revogado é reuso, mesmo se já expirou', () => {
    expect(decideRefresh({ revokedAt: now, expiresAt: later }, now)).toBe('reused');
    expect(decideRefresh({ revokedAt: now, expiresAt: now }, later)).toBe('reused');
  });

  it('expira no instante exato do prazo', () => {
    expect(decideRefresh({ revokedAt: null, expiresAt: now }, now)).toBe('expired');
  });
});
