import { slugify, slugSchema } from './slug';

describe('slugify', () => {
  it.each([
    ['Camiseta Básica', 'camiseta-basica'],
    ['  Calça   Jeans -- Slim!  ', 'calca-jeans-slim'],
    ['Ação & Reação 2026', 'acao-reacao-2026'],
  ])('%p → %p', (input, expected) => {
    expect(slugify(input)).toBe(expected);
  });

  it('o resultado sempre passa na validação de slug', () => {
    expect(slugSchema.safeParse(slugify('Tênis Corrida — Edição Ñ')).success).toBe(true);
  });

  it('não termina em hífen depois de cortar no tamanho máximo', () => {
    const slug = slugify(`${'a'.repeat(119)} b`);

    expect(slug.endsWith('-')).toBe(false);
    expect(slug.length).toBeLessThanOrEqual(120);
  });
});
