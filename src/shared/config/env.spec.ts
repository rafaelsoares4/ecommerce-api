import { validateEnv } from './env';

const valid = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5433/db?schema=public',
  REDIS_URL: 'redis://localhost:6380',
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

  it('falha com NODE_ENV desconhecido', () => {
    expect(() => validateEnv({ ...valid, NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
  });
});
