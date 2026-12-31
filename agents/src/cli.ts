import { join } from 'node:path';
import { runCommand } from './commands.ts';
import { withEnvFile } from './env.ts';
import { AGENTS_DIR } from './paths.ts';
import { errorText } from './render.ts';

try {
  // IRIS_ENV_FILE existe para os testes não usarem a chave de quem roda.
  const envFile = process.env.IRIS_ENV_FILE ?? join(AGENTS_DIR, '.env');
  Object.assign(process.env, withEnvFile(process.env, envFile));
  await runCommand(process.argv.slice(2));
} catch (error) {
  console.error(errorText(error));
  process.exitCode = 1;
}
