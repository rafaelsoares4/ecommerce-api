import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ApiKeyAuthGuard } from './api-key-auth.guard';
import { PermissionsGuard } from './permissions.guard';

/** Guards globais, nesta ordem: primeiro identifica quem pediu, depois confere as permissões. */
@Module({
  providers: [
    { provide: APP_GUARD, useClass: ApiKeyAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AuthzModule {}
