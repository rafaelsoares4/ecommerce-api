import type { Role } from '../../shared/auth/permissions';

export type UserStatus = 'ACTIVE' | 'DISABLED';

export interface UserCredentials {
  id: string;
  role: Role;
  status: UserStatus;
  passwordHash: string;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  /** Segundos até o access token expirar. */
  expiresIn: number;
}
