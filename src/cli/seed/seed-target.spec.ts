import { assertSeedTarget } from './seed-target';

describe('assertSeedTarget', () => {
  const target =
    (host: string, NODE_ENV: 'development' | 'production' = 'development') =>
    () =>
      assertSeedTarget({ NODE_ENV, DATABASE_URL: `postgresql://user:segredo@${host}/loja` });

  it('aceita um banco desta máquina', () => {
    for (const host of ['localhost:5433', '127.0.0.1:5433', '[::1]:5433']) {
      expect(target(host)).not.toThrow();
    }
  });

  it('recusa um banco remoto mesmo sem NODE_ENV de produção, sem mostrar a senha', () => {
    for (const host of ['db.exemplo.com', 'localhost.exemplo.com', '10.0.0.5:5432']) {
      expect(target(host)).toThrow('só entram num banco local');
      expect(target(host)).not.toThrow('segredo');
    }
  });

  it('confere o ?host= da URL, que o pg usa no lugar do endereço', () => {
    const DATABASE_URL = 'postgresql://user@localhost/loja?host=db.exemplo.com';
    expect(() => assertSeedTarget({ NODE_ENV: 'development', DATABASE_URL })).toThrow(
      '"db.exemplo.com"',
    );
  });

  it('recusa produção mesmo com banco local', () => {
    expect(target('localhost', 'production')).toThrow('não entram em produção');
  });
});
