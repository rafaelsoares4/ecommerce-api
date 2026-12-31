import { createHmac, timingSafeEqual } from 'node:crypto';

/** Folga entre o relógio do gateway e o nosso; fora dela, o aviso pode ser uma repetição. */
export const TOLERANCE_SECONDS = 5 * 60;

const ID = /^[A-Za-z0-9_-]{1,100}$/;
const TIMESTAMP = /^\d{1,12}$/;
/** Versão 1: HMAC-SHA256 em base64. Outras versões são ignoradas, nunca aceitas. */
const SIGNATURE_V1 = /^v1,([A-Za-z0-9+/]{43}=)$/;

type Headers = Record<string, string | string[] | undefined>;

/**
 * Confere a assinatura de um webhook: HMAC de `id.timestamp.corpo cru`. Devolve o id do evento,
 * ou null se algo não confere (sem dizer o quê). O corpo só deve ser interpretado depois.
 *
 * Aceita mais de um segredo e mais de uma assinatura, para trocar o segredo sem perder avisos.
 */
export function verifiedEventId(
  headers: Headers,
  rawBody: Buffer,
  secrets: readonly string[],
  now: Date,
): string | null {
  const id = headers['webhook-id'];
  const timestamp = headers['webhook-timestamp'];
  const signatures = headers['webhook-signature'];
  if (typeof id !== 'string' || !ID.test(id)) return null;
  if (typeof timestamp !== 'string' || !TIMESTAMP.test(timestamp)) return null;
  if (typeof signatures !== 'string') return null;
  if (Math.abs(now.getTime() / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) return null;

  const expected = secrets.map((secret) =>
    createHmac('sha256', secret).update(`${id}.${timestamp}.`).update(rawBody).digest(),
  );
  const valid = signatures
    .split(' ')
    .slice(0, 5)
    .map((signature) => SIGNATURE_V1.exec(signature)?.[1])
    .filter((value) => value !== undefined)
    .map((value) => Buffer.from(value, 'base64'))
    .some((given) => expected.some((digest) => timingSafeEqual(digest, given)));
  return valid ? id : null;
}
