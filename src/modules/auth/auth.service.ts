import { Injectable } from '@nestjs/common';
import { ACCESS_TOKEN_TTL_SECONDS, AccessTokenService } from '../../shared/auth/access-tokens';
import type { Role } from '../../shared/auth/permissions';
import { RateLimiter, type RateLimit } from '../../shared/cache/rate-limiter';
import { uniqueViolation } from '../../shared/database/prisma-errors';
import { ConflictError, UnauthorizedError } from '../../shared/errors/application-errors';
import { AuthRepository } from './auth.repository';
import type { TokenPair, UserCredentials, UserStatus } from './auth.types';
import { PasswordHasher } from './password-hasher';
import {
  REFRESH_TOKEN_TTL_SECONDS,
  decideRefresh,
  generateRefreshToken,
  hashRefreshToken,
} from './refresh-tokens';

const TOO_MANY_LOGINS = 'Muitas tentativas de login; tente de novo mais tarde';

/** Por IP conta toda tentativa; por email, também (zerado no login certo). Janela de 15 min. */
export const LOGIN_LIMITS = {
  ip: { name: 'login-ip', max: 10, windowSeconds: 15 * 60, message: TOO_MANY_LOGINS },
  email: { name: 'login-email', max: 5, windowSeconds: 15 * 60, message: TOO_MANY_LOGINS },
} satisfies Record<string, RateLimit>;

export const REGISTER_LIMIT: RateLimit = {
  name: 'register-ip',
  max: 10,
  windowSeconds: 60 * 60,
  message: 'Muitos cadastros a partir deste endereço; tente de novo mais tarde',
};

/** Mesma resposta para email inexistente, senha errada e conta desativada: não revela qual. */
const INVALID_LOGIN = 'Email ou senha inválidos';
const INVALID_REFRESH = 'Refresh token inválido ou expirado';

type RefreshOutcome = { ok: true; user: UserCredentials; refreshToken: string } | { ok: false };

@Injectable()
export class AuthService {
  constructor(
    private readonly repo: AuthRepository,
    private readonly hasher: PasswordHasher,
    private readonly accessTokens: AccessTokenService,
    private readonly limiter: RateLimiter,
  ) {}

  async register(input: { email: string; password: string; name: string }, ip: string) {
    await this.limiter.hit(REGISTER_LIMIT, ip);
    const userId = await this.createUser({
      email: input.email,
      password: input.password,
      role: 'CUSTOMER',
      profileName: input.name,
    });
    return this.issueTokens({ id: userId, role: 'CUSTOMER' });
  }

  /** Primeiro admin e os seguintes: só pelo script `npm run admin:create`, nunca por HTTP. */
  createAdmin(email: string, password: string): Promise<string> {
    return this.createUser({ email, password, role: 'ADMIN' });
  }

  /** Para os scripts de `src/cli`, que gravam em nome de um admin. */
  findActiveAdminId(): Promise<string | null> {
    return this.repo.findActiveAdminId();
  }

  async login(input: { email: string; password: string }, ip: string): Promise<TokenPair> {
    await this.limiter.hit(LOGIN_LIMITS.ip, ip);
    await this.limiter.hit(LOGIN_LIMITS.email, input.email);

    const user = await this.repo.findByEmail(input.email);
    // Roda o hash mesmo sem usuário, para o tempo de resposta não revelar se o email existe.
    const passwordOk = await this.hasher.verify(user?.passwordHash ?? null, input.password);
    if (!user || !passwordOk || user.status !== 'ACTIVE') {
      throw new UnauthorizedError(INVALID_LOGIN);
    }

    await this.limiter.reset(LOGIN_LIMITS.email, input.email);
    return this.issueTokens(user);
  }

  /** Troca o refresh token por um par novo. O token usado morre; reuso revoga a família. */
  async refresh(refreshToken: string): Promise<TokenPair> {
    const now = new Date();
    // A transação devolve o resultado em vez de lançar: uma exceção desfaria a revogação.
    const outcome = await this.repo.inTransaction(async (tx): Promise<RefreshOutcome> => {
      const stored = await tx.findRefreshToken(hashRefreshToken(refreshToken));
      if (!stored) return { ok: false };

      const decision = decideRefresh(stored, now);
      if (decision === 'expired') return { ok: false };
      // Já usado, ou usado agora mesmo por outra requisição (o UPDATE condicional não pegou):
      // nos dois casos é reuso.
      if (decision === 'reused' || !(await tx.consumeRefreshToken(stored.id, now))) {
        await tx.revokeFamily(stored.familyId, now);
        return { ok: false };
      }

      const user = await tx.findById(stored.userId);
      if (!user || user.status !== 'ACTIVE') {
        await tx.revokeFamily(stored.familyId, now);
        return { ok: false };
      }

      const next = generateRefreshToken();
      await tx.insertRefreshToken({
        userId: user.id,
        familyId: stored.familyId,
        tokenHash: hashRefreshToken(next),
        expiresAt: stored.expiresAt,
      });
      return { ok: true, user, refreshToken: next };
    });

    if (!outcome.ok) throw new UnauthorizedError(INVALID_REFRESH);
    return this.tokenPair(outcome.user, outcome.refreshToken);
  }

  /** Encerra a sessão (a família do token). Responde igual para token desconhecido. */
  async logout(refreshToken: string): Promise<void> {
    const stored = await this.repo.findRefreshToken(hashRefreshToken(refreshToken));
    if (stored) await this.repo.revokeFamily(stored.familyId, new Date());
  }

  /** Ativa ou desativa uma conta. Desativar derruba todas as sessões (refresh tokens). */
  async setUserStatus(userId: string, status: UserStatus): Promise<void> {
    await this.repo.inTransaction(async (tx) => {
      await tx.setStatus(userId, status);
      if (status === 'DISABLED') await tx.revokeAllForUser(userId, new Date());
    });
  }

  // ---- apoio ---------------------------------------------------------------------------------

  private async createUser(input: {
    email: string;
    password: string;
    role: Role;
    profileName?: string;
  }): Promise<string> {
    const passwordHash = await this.hasher.hash(input.password);
    try {
      return await this.repo.createUser({
        email: input.email,
        passwordHash,
        role: input.role,
        profileName: input.profileName,
      });
    } catch (error) {
      if (uniqueViolation(error) === 'users_email_key') {
        throw new ConflictError('Já existe uma conta com esse email');
      }
      throw error;
    }
  }

  private async issueTokens(user: Pick<UserCredentials, 'id' | 'role'>): Promise<TokenPair> {
    const refreshToken = generateRefreshToken();
    await this.repo.insertRefreshToken({
      userId: user.id,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000),
    });
    return this.tokenPair(user, refreshToken);
  }

  private async tokenPair(
    user: Pick<UserCredentials, 'id' | 'role'>,
    refreshToken: string,
  ): Promise<TokenPair> {
    return {
      accessToken: await this.accessTokens.sign({ userId: user.id, role: user.role }),
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    };
  }
}
