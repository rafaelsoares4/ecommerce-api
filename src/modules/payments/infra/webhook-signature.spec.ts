import { createHmac } from 'node:crypto';
import { TOLERANCE_SECONDS, verifiedEventId } from './webhook-signature';

const now = new Date('2026-12-31T12:00:00Z');
const seconds = now.getTime() / 1000;
const secret = 's'.repeat(32);
const body = Buffer.from('{"valor":"ação"}');

const sign = (key: string, id: string, timestamp: number | string, raw: Buffer | string = body) =>
  `v1,${createHmac('sha256', key).update(`${id}.${timestamp}.`).update(raw).digest('base64')}`;
const headers = (change: Record<string, string | string[] | undefined> = {}) => ({
  'webhook-id': 'evt_1',
  'webhook-timestamp': String(seconds),
  'webhook-signature': sign(secret, 'evt_1', seconds),
  ...change,
});

describe('verifiedEventId', () => {
  it('devolve o id do evento com a assinatura certa', () => {
    expect(verifiedEventId(headers(), body, [secret], now)).toBe('evt_1');
  });

  it('na troca de segredo, aceita o antigo e o novo, e várias assinaturas no header', () => {
    const novo = 'n'.repeat(32);
    expect(verifiedEventId(headers(), body, [novo, secret], now)).toBe('evt_1');
    const both = `${sign(novo, 'evt_1', seconds)} ${sign(secret, 'evt_1', seconds)}`;
    expect(verifiedEventId(headers({ 'webhook-signature': both }), body, [secret], now)).toBe(
      'evt_1',
    );
  });

  it('aceita o relógio no limite da tolerância, para trás e para a frente, e nada além', () => {
    const at = (timestamp: number) =>
      verifiedEventId(
        headers({
          'webhook-timestamp': String(timestamp),
          'webhook-signature': sign(secret, 'evt_1', timestamp),
        }),
        body,
        [secret],
        now,
      );
    expect(at(seconds - TOLERANCE_SECONDS)).toBe('evt_1');
    expect(at(seconds + TOLERANCE_SECONDS)).toBe('evt_1');
    expect(at(seconds - TOLERANCE_SECONDS - 1)).toBeNull();
    expect(at(seconds + TOLERANCE_SECONDS + 1)).toBeNull();
  });

  it('recusa corpo alterado', () => {
    expect(verifiedEventId(headers(), Buffer.from('{}'), [secret], now)).toBeNull();
  });

  it.each<[string, Record<string, string | string[] | undefined>]>([
    ['sem assinatura', { 'webhook-signature': undefined }],
    ['assinatura vazia', { 'webhook-signature': '' }],
    ['outro segredo', { 'webhook-signature': sign('x'.repeat(32), 'evt_1', seconds) }],
    ['outra versão', { 'webhook-signature': headers()['webhook-signature'].replace('v1', 'v0') }],
    ['assinatura curta', { 'webhook-signature': 'v1,YWJj' }],
    ['header repetido', { 'webhook-signature': ['a', 'b'] }],
    ['id trocado', { 'webhook-id': 'evt_2' }],
    ['sem id', { 'webhook-id': undefined }],
    [
      'id com caractere fora do formato',
      { 'webhook-id': 'evt 1', 'webhook-signature': sign(secret, 'evt 1', seconds) },
    ],
    ['horário trocado', { 'webhook-timestamp': String(seconds - 1) }],
    [
      'horário que não é número',
      { 'webhook-timestamp': 'NaN', 'webhook-signature': sign(secret, 'evt_1', 'NaN') },
    ],
  ])('recusa: %s', (_, change) => {
    expect(verifiedEventId(headers(change), body, [secret], now)).toBeNull();
  });

  it('sem segredo configurado, recusa tudo', () => {
    expect(verifiedEventId(headers(), body, [], now)).toBeNull();
  });
});
