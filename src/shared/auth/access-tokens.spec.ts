import { JwtService } from '@nestjs/jwt';
import { AccessTokenService, TOKEN_AUDIENCE, TOKEN_ISSUER } from './access-tokens';

const SECRET = 's'.repeat(64);
const USER_ID = '0190a000-0000-7000-8000-000000000001';

function serviceWith(
  overrides: { secret?: string; issuer?: string; audience?: string; expiresIn?: number } = {},
) {
  return new AccessTokenService(
    new JwtService({
      secret: overrides.secret ?? SECRET,
      signOptions: {
        algorithm: 'HS256',
        expiresIn: overrides.expiresIn ?? 900,
        issuer: overrides.issuer ?? TOKEN_ISSUER,
        audience: overrides.audience ?? TOKEN_AUDIENCE,
      },
      verifyOptions: { algorithms: ['HS256'], issuer: TOKEN_ISSUER, audience: TOKEN_AUDIENCE },
    }),
  );
}

describe('AccessTokenService', () => {
  const service = serviceWith();

  it('ida e volta: as claims voltam como foram emitidas', async () => {
    const token = await service.sign({ userId: USER_ID, role: 'CUSTOMER' });

    await expect(service.verify(token)).resolves.toEqual({ userId: USER_ID, role: 'CUSTOMER' });
  });

  it.each([
    ['outro segredo', { secret: 'x'.repeat(64) }],
    ['outro emissor', { issuer: 'outro' }],
    ['outra audiência', { audience: 'outra' }],
    ['expirado', { expiresIn: -10 }],
  ])('recusa token de %s', async (_, overrides) => {
    const token = await serviceWith(overrides).sign({ userId: USER_ID, role: 'ADMIN' });

    await expect(service.verify(token)).resolves.toBeNull();
  });

  it('recusa alg none', async () => {
    const token = await service.sign({ userId: USER_ID, role: 'CUSTOMER' });
    const [, payload] = token.split('.');
    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${payload}.`;

    await expect(service.verify(none)).resolves.toBeNull();
  });

  it('recusa token assinado com o segredo certo mas sem exp', async () => {
    const jwt = new JwtService({ secret: SECRET });
    const token = await jwt.signAsync(
      { role: 'ADMIN', typ: 'access' },
      { subject: USER_ID, issuer: TOKEN_ISSUER, audience: TOKEN_AUDIENCE },
    );

    await expect(service.verify(token)).resolves.toBeNull();
  });

  it('recusa token válido com claims fora do formato (papel desconhecido)', async () => {
    const jwt = new JwtService({ secret: SECRET });
    const token = await jwt.signAsync(
      { role: 'ROOT', typ: 'access' },
      { subject: USER_ID, issuer: TOKEN_ISSUER, audience: TOKEN_AUDIENCE, expiresIn: 60 },
    );

    await expect(service.verify(token)).resolves.toBeNull();
  });
});
