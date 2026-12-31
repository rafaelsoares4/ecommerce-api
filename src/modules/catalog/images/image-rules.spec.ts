import {
  MAX_IMAGES_PER_PRODUCT,
  assertCanAddImage,
  assertCompleteOrder,
  findOptionValueId,
} from './image-rules';

describe('regras das fotos', () => {
  it('aceita até o máximo de fotos, e nenhuma em produto arquivado', () => {
    expect(() => assertCanAddImage('DRAFT', MAX_IMAGES_PER_PRODUCT - 1)).not.toThrow();
    expect(() => assertCanAddImage('ACTIVE', MAX_IMAGES_PER_PRODUCT)).toThrow(/máximo de 10/);
    expect(() => assertCanAddImage('ARCHIVED', 0)).toThrow(/Restaure o produto/);
  });

  it('acha o valor de opção sem diferenciar maiúsculas e acentos', () => {
    const options = [{ name: 'Cor', values: [{ id: 'v1', value: 'Limão' }] }];
    expect(findOptionValueId(options, { name: 'cor', value: 'limao' })).toBe('v1');
    expect(() => findOptionValueId(options, { name: 'Tamanho', value: 'M' })).toThrow(
      /não tem a opção Tamanho/,
    );
    expect(() => findOptionValueId(options, { name: 'Cor', value: 'Azul' })).toThrow(
      /"Azul" não é um valor de Cor/,
    );
  });

  it('a nova ordem precisa ter todas as fotos, uma vez cada', () => {
    expect(() => assertCompleteOrder(['a', 'b'], ['b', 'a'])).not.toThrow();
    for (const wanted of [['a'], ['a', 'a'], ['a', 'c'], ['a', 'b', 'c'], ['a', 'b', 'b']]) {
      expect(() => assertCompleteOrder(['a', 'b'], wanted)).toThrow(/uma vez cada/);
    }
  });
});
