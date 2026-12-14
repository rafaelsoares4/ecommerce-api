import { ForbiddenException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import type { Env } from '../config/env';
import { ApiKeyAuthGuard } from './api-key-auth.guard';
import { PermissionsGuard } from './permissions.guard';
import type { Permission, Principal } from './permissions';

const KEY = 'k'.repeat(40);

function contextFor(request: Partial<FastifyRequest>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => undefined,
    getClass: () => undefined,
  } as unknown as ExecutionContext;
}

describe('ApiKeyAuthGuard', () => {
  const guard = new ApiKeyAuthGuard({ get: () => KEY } as unknown as ConfigService<Env, true>);

  it('sem chave, segue anônimo (as rotas públicas continuam abertas)', () => {
    const request: Partial<FastifyRequest> = { headers: {} };

    expect(guard.canActivate(contextFor(request))).toBe(true);
    expect(request.principal).toBeUndefined();
  });

  it('com a chave certa, identifica como admin com todas as permissões', () => {
    const request: Partial<FastifyRequest> = { headers: { 'x-api-key': KEY } };

    guard.canActivate(contextFor(request));

    expect(request.principal).toMatchObject({ kind: 'api-key', permissions: ['catalog:write'] });
  });

  it.each([['errada'], [`${KEY}x`], [['duas', 'chaves']]])('recusa a chave %p com 401', (key) => {
    const request = { headers: { 'x-api-key': key } } as unknown as FastifyRequest;

    expect(() => guard.canActivate(contextFor(request))).toThrow(UnauthorizedException);
  });
});

describe('PermissionsGuard', () => {
  function guardRequiring(required: Permission[] | undefined) {
    const reflector = new Reflector();
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(required);
    return new PermissionsGuard(reflector);
  }
  const principal = (permissions: Permission[]): Principal => ({
    kind: 'user',
    id: 'u1',
    permissions,
  });

  it('libera a rota que não exige permissão', () => {
    expect(guardRequiring(undefined).canActivate(contextFor({}))).toBe(true);
  });

  it('responde 401 para quem não se identificou', () => {
    expect(() => guardRequiring(['catalog:write']).canActivate(contextFor({}))).toThrow(
      UnauthorizedException,
    );
  });

  it('responde 403 para quem não tem a permissão', () => {
    const context = contextFor({ principal: principal([]) });

    expect(() => guardRequiring(['catalog:write']).canActivate(context)).toThrow(
      ForbiddenException,
    );
  });

  it('libera quem tem a permissão', () => {
    const context = contextFor({ principal: principal(['catalog:write']) });

    expect(guardRequiring(['catalog:write']).canActivate(context)).toBe(true);
  });
});
