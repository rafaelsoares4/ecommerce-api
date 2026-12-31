import { JWT_SECRET_PLACEHOLDER, validateEnv } from './env';

const valid = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5433/db?schema=public',
  REDIS_URL: 'redis://localhost:6380',
  JWT_SECRET: 'k'.repeat(32),
  PAYMENT_GATEWAY_URL: 'http://localhost:3334',
  PAYMENT_GATEWAY_API_KEY: 'g'.repeat(32),
  PAYMENT_WEBHOOK_SECRETS: 'w'.repeat(32),
  STORAGE_ENDPOINT: 'http://localhost:7070',
  STORAGE_ACCESS_KEY_ID: 'chave',
  STORAGE_SECRET_ACCESS_KEY: 's'.repeat(16),
  IMAGES_PUBLIC_URL: 'http://localhost:7070/product-images',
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
      STORAGE_REGION: 'us-east-1',
      STORAGE_BUCKET: 'product-images',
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

  it('em produção, o gateway, o armazenamento e as fotos só com https', () => {
    const secure = {
      ...valid,
      NODE_ENV: 'production',
      PAYMENT_GATEWAY_URL: 'https://gateway.exemplo',
      STORAGE_ENDPOINT: 'https://s3.exemplo',
      IMAGES_PUBLIC_URL: 'https://fotos.exemplo',
    };
    expect(() => validateEnv(secure)).not.toThrow();
    for (const name of ['PAYMENT_GATEWAY_URL', 'STORAGE_ENDPOINT', 'IMAGES_PUBLIC_URL']) {
      expect(() => validateEnv({ ...secure, [name]: 'http://inseguro.exemplo' })).toThrow(
        new RegExp(`em produção, use https[\\s\\S]*${name}`),
      );
    }
  });

  it('endereço das fotos sem barra no fim, e recusa bucket e endereço malformados', () => {
    const withUrl = (url: string) => validateEnv({ ...valid, IMAGES_PUBLIC_URL: url });
    expect(withUrl('https://fotos.exemplo/loja//').IMAGES_PUBLIC_URL).toBe(
      'https://fotos.exemplo/loja',
    );
    expect(() => withUrl('https://fotos.exemplo/?x=1')).toThrow(/IMAGES_PUBLIC_URL/);
    for (const bucket of ['Fotos', 'a', '../fotos', '-fotos']) {
      expect(() => validateEnv({ ...valid, STORAGE_BUCKET: bucket })).toThrow(/STORAGE_BUCKET/);
    }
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
