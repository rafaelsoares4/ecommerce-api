import { ForbiddenException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import type { AccessClaims, AccessTokenService } from './access-tokens';
import { JwtAuthGuard } from './jwt-auth.guard';
import { PermissionsGuard } from './permissions.guard';
import type { Permission, Principal } from './permissions';
import { AUTHENTICATED_KEY, PERMISSIONS_KEY } from './require-permissions.decorator';

const USER_ID = '0190a000-0000-7000-8000-000000000001';

function contextFor(request: Partial<FastifyRequest>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => undefined,
    getClass: () => undefined,
  } as unknown as ExecutionContext;
}

describe('JwtAuthGuard', () => {
  const tokens = {
    verify: (token: string): Promise<AccessClaims | null> =>
      Promise.resolve(token === 'valido' ? { userId: USER_ID, role: 'ADMIN' } : null),
  } as AccessTokenService;
  const reflectorWith = (ignore?: boolean) => {
    const reflector = new Reflector();
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(ignore);
    return reflector;
  };
  const guard = new JwtAuthGuard(tokens, reflectorWith());

  it('sem Authorization, segue anônimo (as rotas públicas continuam abertas)', async () => {
    const request: Partial<FastifyRequest> = { headers: {} };

    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);
    expect(request.principal).toBeUndefined();
  });

  it('com token válido, identifica o usuário com as permissões calculadas do papel', async () => {
    const request: Partial<FastifyRequest> = { headers: { authorization: 'Bearer valido' } };

    await guard.canActivate(contextFor(request));

    expect(request.principal).toEqual({
      userId: USER_ID,
      role: 'ADMIN',
      permissions: [
        'catalog:write',
        'customers:read',
        'customers:write',
        'inventory:read',
        'inventory:write',
        'orders:read',
        'orders:write',
        'payments:read',
        'shipping:read',
        'shipping:write',
      ],
    });
  });

  it('aceita o esquema em qualquer caixa (RFC 7235)', async () => {
    const request: Partial<FastifyRequest> = { headers: { authorization: 'bearer valido' } };

    await guard.canActivate(contextFor(request));

    expect(request.principal?.userId).toBe(USER_ID);
  });

  it('em rota com @IgnoreAccessToken, nem lê o header', async () => {
    const request = { headers: { authorization: 'Bearer vencido' } } as unknown as FastifyRequest;

    await expect(
      new JwtAuthGuard(tokens, reflectorWith(true)).canActivate(contextFor(request)),
    ).resolves.toBe(true);
    expect(request.principal).toBeUndefined();
  });

  it.each([['Bearer invalido'], ['valido'], ['Basic dXNlcjpwYXNz'], ['Bearer '], ['Bearer a b']])(
    'recusa %p com 401',
    async (authorization) => {
      const request = { headers: { authorization } } as unknown as FastifyRequest;

      await expect(guard.canActivate(contextFor(request))).rejects.toThrow(UnauthorizedException);
    },
  );
});

describe('PermissionsGuard', () => {
  function guardWith(metadata: { permissions?: Permission[]; authenticated?: boolean }) {
    const reflector = new Reflector();
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockImplementation((key) =>
        key === PERMISSIONS_KEY
          ? metadata.permissions
          : key === AUTHENTICATED_KEY
            ? metadata.authenticated
            : undefined,
      );
    return new PermissionsGuard(reflector);
  }
  const principal = (permissions: Permission[]): Principal => ({
    userId: USER_ID,
    role: 'CUSTOMER',
    permissions,
  });

  it('libera a rota pública', () => {
    expect(guardWith({}).canActivate(contextFor({}))).toBe(true);
  });

  it('responde 401 para anônimo em rota que exige permissão', () => {
    expect(() => guardWith({ permissions: ['catalog:write'] }).canActivate(contextFor({}))).toThrow(
      UnauthorizedException,
    );
  });

  it('responde 401 para anônimo em rota que só exige login', () => {
    expect(() => guardWith({ authenticated: true }).canActivate(contextFor({}))).toThrow(
      UnauthorizedException,
    );
  });

  it('libera qualquer usuário logado em rota que só exige login', () => {
    const context = contextFor({ principal: principal([]) });

    expect(guardWith({ authenticated: true }).canActivate(context)).toBe(true);
  });

  it('responde 403 para quem não tem a permissão', () => {
    const context = contextFor({ principal: principal([]) });

    expect(() => guardWith({ permissions: ['catalog:write'] }).canActivate(context)).toThrow(
      ForbiddenException,
    );
  });

  it('libera quem tem a permissão', () => {
    const context = contextFor({ principal: principal(['catalog:write']) });

    expect(guardWith({ permissions: ['catalog:write'] }).canActivate(context)).toBe(true);
  });
});
