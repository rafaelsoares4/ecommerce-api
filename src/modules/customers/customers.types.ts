import type { Role } from '../../shared/auth/permissions';

export type CustomerStatus = 'ACTIVE' | 'DISABLED';

export interface ProfileRecord {
  name: string;
  phone: string | null;
  document: string | null;
}

export interface AccountRecord {
  id: string;
  email: string;
  role: Role;
  status: CustomerStatus;
  createdAt: Date;
  profile: ProfileRecord | null;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
