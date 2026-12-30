import { JWT_SECRET_PLACEHOLDER, validateEnv } from './env';

const valid = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5433/db?schema=public',
  REDIS_URL: 'redis://localhost:6380',
  JWT_SECRET: 'k'.repeat(32),
};

describe('validateEnv', () => {
  it('aplica os valores padrão e converte a porta para número', () => {
    const env = validateEnv({ ...valid, PORT: '4000' });

    expect(env).toEqual({
      ...valid,
      NODE_ENV: 'development',
      PORT: 4000,
      SHIPPING_DEFAULT_CENTS: 1990,
      SHIPPING_FREE_ABOVE_CENTS: 29900,
      JOBS_ENABLED: true,
    });
  });

  it('falha quando falta uma variável obrigatória', () => {
    expect(() => validateEnv({ REDIS_URL: valid.REDIS_URL })).toThrow(/DATABASE_URL/);
  });

  it('falha quando a URL do banco não é do Postgres', () => {
    expect(() => validateEnv({ ...valid, DATABASE_URL: 'mysql://localhost/db' })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('falha com segredo do JWT curto', () => {
    expect(() => validateEnv({ ...valid, JWT_SECRET: 'curta' })).toThrow(/JWT_SECRET/);
  });

  it('recusa subir com o segredo de exemplo do .env.example', () => {
    expect(() => validateEnv({ ...valid, JWT_SECRET: JWT_SECRET_PLACEHOLDER })).toThrow(
      /troque o valor de exemplo/,
    );
  });

  it('falha com NODE_ENV desconhecido', () => {
    expect(() => validateEnv({ ...valid, NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
  });
});
