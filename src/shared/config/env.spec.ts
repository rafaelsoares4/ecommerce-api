import { JWT_SECRET_PLACEHOLDER, validateEnv } from './env';

const valid = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5433/db?schema=public',
  REDIS_URL: 'redis://localhost:6380',
  JWT_SECRET: 'k'.repeat(32),
  PAYMENT_GATEWAY_URL: 'http://localhost:3334',
  PAYMENT_GATEWAY_API_KEY: 'g'.repeat(32),
  PAYMENT_WEBHOOK_SECRETS: 'w'.repeat(32),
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
      TRUSTED_PROXIES: [],
      PAYMENT_WEBHOOK_SECRETS: ['w'.repeat(32)],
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

  it('aceita dois segredos de webhook durante a troca, e recusa um curto, vazio ou de exemplo', () => {
    const [novo, antigo] = ['n'.repeat(32), 'a'.repeat(32)];
    const withSecrets = (list: string) =>
      validateEnv({ ...valid, PAYMENT_WEBHOOK_SECRETS: list }).PAYMENT_WEBHOOK_SECRETS;
    expect(withSecrets(`${novo}, ${antigo}`)).toEqual([novo, antigo]);
    for (const bad of ['', `${novo},`, `${novo},curto`, `troque-${novo}`]) {
      expect(() => withSecrets(bad)).toThrow(/PAYMENT_WEBHOOK_SECRETS/);
    }
  });

  it('recusa endereço de gateway com caminho, que se perderia nas chamadas', () => {
    const withUrl = (url: string) => () => validateEnv({ ...valid, PAYMENT_GATEWAY_URL: url });
    expect(withUrl('https://gateway.exemplo:8443/')).not.toThrow();
    for (const bad of ['https://gateway.exemplo/v1', 'ftp://gateway.exemplo', 'gateway']) {
      expect(withUrl(bad)).toThrow(/PAYMENT_GATEWAY_URL/);
    }
  });

  it('em produção, só aceita gateway com https', () => {
    const production = (url: string) => () =>
      validateEnv({ ...valid, NODE_ENV: 'production', PAYMENT_GATEWAY_URL: url });
    expect(production('https://gateway.exemplo')).not.toThrow();
    expect(production('http://gateway.exemplo')).toThrow(/em produção, use https/);
  });

  it('aceita IPs e faixas de proxy, e recusa valor inválido ou faixa ampla demais', () => {
    const withProxies = (list: string) =>
      validateEnv({ ...valid, TRUSTED_PROXIES: list }).TRUSTED_PROXIES;
    expect(withProxies(' ')).toEqual([]);
    expect(withProxies('10.0.0.5, 10.0.0.0/8')).toEqual(['10.0.0.5', '10.0.0.0/8']);
    for (const bad of ['true', 'loopback', '1', '10.0.0.5,', '::1', '0.0.0.0/0', '0.0.0.0/7']) {
      expect(() => withProxies(bad)).toThrow(/TRUSTED_PROXIES/);
    }
  });

  it('falha com NODE_ENV desconhecido', () => {
    expect(() => validateEnv({ ...valid, NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
  });
});
