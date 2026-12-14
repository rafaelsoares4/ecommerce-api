import { Module } from '@nestjs/common';
import { AuthzModule } from '../../shared/auth/auth.module';
import { AuthController } from './auth.controller';
import { AuthRepository } from './auth.repository';
import { AuthService } from './auth.service';
import { PasswordHasher } from './password-hasher';

/**
 * Identidade: contas, senhas e sessões. Exporta o AuthService para o módulo customers
 * desativar contas e para o script de criação de admin.
 */
@Module({
  imports: [AuthzModule],
  controllers: [AuthController],
  providers: [AuthService, AuthRepository, PasswordHasher],
  exports: [AuthService],
})
export class AuthModule {}
