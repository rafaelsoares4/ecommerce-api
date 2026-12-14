import { isValidCpf, onlyDigits } from './cpf';

describe('isValidCpf', () => {
  it.each(['52998224725', '11144477735', '39053344705'])('aceita %s', (cpf) => {
    expect(isValidCpf(cpf)).toBe(true);
  });

  it.each([
    ['primeiro dígito errado', '52998224735'],
    ['segundo dígito errado', '52998224724'],
    ['sequência repetida', '11111111111'],
    ['curto', '5299822472'],
    ['com máscara (recebe só dígitos)', '529.982.247-25'],
  ])('recusa %s', (_, cpf) => {
    expect(isValidCpf(cpf)).toBe(false);
  });
});

describe('onlyDigits', () => {
  it('tira máscara e espaços', () => {
    expect(onlyDigits(' 529.982.247-25 ')).toBe('52998224725');
  });
});
