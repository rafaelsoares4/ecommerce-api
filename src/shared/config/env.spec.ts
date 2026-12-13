import { ADMIN_API_KEY_PLACEHOLDER, validateEnv } from './env';

const valid = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5433/db?schema=public',
  REDIS_URL: 'redis://localhost:6380',
  ADMIN_API_KEY: 'k'.repeat(32),
};

describe('validateEnv', () => {
  it('aplica os valores padrão e converte a porta para número', () => {
    const env = validateEnv({ ...valid, PORT: '4000' });

    expect(env).toEqual({ ...valid, NODE_ENV: 'development', PORT: 4000 });
  });

  it('falha quando falta uma variável obrigatória', () => {
    expect(() => validateEnv({ REDIS_URL: valid.REDIS_URL })).toThrow(/DATABASE_URL/);
  });

  it('falha quando a URL do banco não é do Postgres', () => {
    expect(() => validateEnv({ ...valid, DATABASE_URL: 'mysql://localhost/db' })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('falha com chave de administração curta', () => {
    expect(() => validateEnv({ ...valid, ADMIN_API_KEY: 'curta' })).toThrow(/ADMIN_API_KEY/);
  });

  it('recusa subir com a chave de exemplo do .env.example', () => {
    expect(() => validateEnv({ ...valid, ADMIN_API_KEY: ADMIN_API_KEY_PLACEHOLDER })).toThrow(
      /troque o valor de exemplo/,
    );
  });

  it('falha com NODE_ENV desconhecido', () => {
    expect(() => validateEnv({ ...valid, NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
  });
});
