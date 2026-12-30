import { parseIdempotencyKey } from './idempotency-key';

describe('parseIdempotencyKey', () => {
  it('aceita um UUID', () => {
    const key = '0190a1b2-0000-7000-8000-000000000000';
    expect(parseIdempotencyKey(key)).toBe(key);
  });

  it.each([undefined, '', 'curta', 'a'.repeat(129), 'com espaço no meio 123', ['a'.repeat(20)]])(
    'recusa %p',
    (header) => {
      expect(() => parseIdempotencyKey(header)).toThrow('Idempotency-Key');
    },
  );
});
