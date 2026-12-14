import { NestFactory } from '@nestjs/core';
import { z } from 'zod';
import { AppModule } from '../app.module';
import { AuthService } from '../modules/auth/auth.service';
import { emailSchema, passwordSchema } from '../modules/auth/dto/auth.dto';

/**
 * Cria um usuário admin. É o único jeito de criar admin: não há rota HTTP para isso.
 *
 *   read -s ADMIN_PASSWORD && export ADMIN_PASSWORD
 *   ADMIN_EMAIL=voce@exemplo.com npm run admin:create
 *
 * A senha vem do ambiente (não de argumento, que fica visível no `ps` e no histórico do shell).
 */
async function main(): Promise<void> {
  const input = z
    .object({ ADMIN_EMAIL: emailSchema, ADMIN_PASSWORD: passwordSchema })
    .safeParse(process.env);
  if (!input.success) {
    console.error(`Variáveis inválidas:\n${z.prettifyError(input.error)}`);
    process.exitCode = 1;
    return;
  }

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const id = await app
      .get(AuthService)
      .createAdmin(input.data.ADMIN_EMAIL, input.data.ADMIN_PASSWORD);
    console.log(`Admin criado: ${input.data.ADMIN_EMAIL} (${id})`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    await app.close();
  }
}

void main();
