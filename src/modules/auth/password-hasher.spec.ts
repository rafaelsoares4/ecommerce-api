import { PasswordHasher } from './password-hasher';

describe('PasswordHasher', () => {
  const hasher = new PasswordHasher();

  it('gera argon2id com os parâmetros mínimos da OWASP', async () => {
    const hash = await hasher.hash('senha-forte-1');

    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  });

  it('confere a senha certa e recusa a errada', async () => {
    const hash = await hasher.hash('senha-forte-1');

    await expect(hasher.verify(hash, 'senha-forte-1')).resolves.toBe(true);
    await expect(hasher.verify(hash, 'senha-forte-2')).resolves.toBe(false);
  });

  it('sem hash (usuário inexistente), roda o hash fictício e devolve false', async () => {
    await expect(hasher.verify(null, 'senha-que-nunca-confere')).resolves.toBe(false);
  });

  it('hash corrompido vira senha errada, sem lançar', async () => {
    await expect(hasher.verify('nao-e-um-hash', 'qualquer')).resolves.toBe(false);
  });
});
