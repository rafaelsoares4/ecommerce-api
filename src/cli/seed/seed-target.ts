import type { Env } from '../../shared/config/env';

const LOCAL_HOSTS: readonly string[] = ['localhost', '127.0.0.1', '[::1]'];

/**
 * Os produtos de exemplo só entram num banco desta máquina. Conferir só o NODE_ENV não basta: sem
 * ele, o ambiente é tratado como desenvolvimento, mesmo com o DATABASE_URL de um banco remoto.
 */
export function assertSeedTarget(env: Pick<Env, 'NODE_ENV' | 'DATABASE_URL'>): void {
  if (env.NODE_ENV === 'production') {
    throw new Error('Os produtos de exemplo não entram em produção');
  }
  const url = new URL(env.DATABASE_URL);
  // O pg usa o `?host=` da URL no lugar do endereço.
  const host = url.searchParams.get('host') || url.hostname;
  if (!LOCAL_HOSTS.includes(host)) {
    throw new Error(`Os produtos de exemplo só entram num banco local, e este é "${host}"`);
  }
}
