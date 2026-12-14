import { Injectable } from '@nestjs/common';
import { hash, verify, type Algorithm } from '@node-rs/argon2';

/** `Algorithm.Argon2id`: o enum é `const` e o `isolatedModules` não deixa usá-lo como valor. */
const ARGON2ID = 2 as Algorithm;

/**
 * argon2id com o mínimo da OWASP: 19 MiB, 2 iterações, paralelismo 1. Os parâmetros ficam no
 * próprio hash (formato PHC), então mudá-los não invalida as senhas já gravadas.
 */
const OPTIONS = {
  algorithm: ARGON2ID,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

@Injectable()
export class PasswordHasher {
  /** Hash de uma senha qualquer, para o login gastar o mesmo tempo quando o email não existe. */
  private readonly dummy = hash('senha-que-nunca-confere', OPTIONS);

  hash(password: string): Promise<string> {
    return hash(password, OPTIONS);
  }

  /** Confere a senha. Sem hash (usuário inexistente), roda contra o hash fictício e devolve false. */
  async verify(passwordHash: string | null, password: string): Promise<boolean> {
    const target = passwordHash ?? (await this.dummy);
    try {
      const ok = await verify(target, password);
      return passwordHash !== null && ok;
    } catch {
      // Hash corrompido no banco: trata como senha errada, sem derrubar a requisição.
      return false;
    }
  }
}
