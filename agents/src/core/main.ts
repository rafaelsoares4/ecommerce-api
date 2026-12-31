import { join } from 'node:path';
import { withEnvFile } from './env.ts';
import { AGENTS_DIR } from './paths.ts';
import { errorText } from './text.ts';

/** A entrada dos comandos: carrega o `agents/.env` e mostra o erro sem a pilha. */
export async function main(run: (args: string[]) => void | Promise<void>): Promise<void> {
  try {
    // IRIS_ENV_FILE existe para os testes não usarem a chave de quem roda.
    const envFile = process.env.IRIS_ENV_FILE ?? join(AGENTS_DIR, '.env');
    Object.assign(process.env, withEnvFile(process.env, envFile));
    await run(process.argv.slice(2));
  } catch (error) {
    console.error(errorText(error));
    process.exitCode = 1;
  }
}
