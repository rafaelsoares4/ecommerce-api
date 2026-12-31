import { DomainError } from '../../../shared/errors/application-errors';
import { same, type ProductStatus } from '../products/catalog-rules';

/** Regras das fotos em funções puras, sem banco, armazenamento nem Nest. */

export const MAX_IMAGES_PER_PRODUCT = 10;

/** Valor de opção que a foto mostra: { name: 'Cor', value: 'Azul' }. */
export interface ImageOption {
  name: string;
  value: string;
}

/** Pasta das fotos no bucket: a única com leitura pública. */
export const IMAGES_PREFIX = 'products/';

/** Endereço do arquivo no armazenamento. O nome é nosso; nada do que o cliente envia entra nele. */
export function imageKey(productId: string, imageId: string): string {
  return `${IMAGES_PREFIX}${productId}/${imageId}.webp`;
}

export function assertCanAddImage(productStatus: ProductStatus, currentImages: number): void {
  if (productStatus === 'ARCHIVED') {
    throw new DomainError('Restaure o produto antes de adicionar fotos');
  }
  if (currentImages >= MAX_IMAGES_PER_PRODUCT) {
    throw new DomainError(`O produto já tem o máximo de ${MAX_IMAGES_PER_PRODUCT} fotos`);
  }
}

/** Id do valor de opção, sem diferenciar maiúsculas e acentos, como no resto do catálogo. */
export function findOptionValueId(
  options: { name: string; values: { id: string; value: string }[] }[],
  chosen: ImageOption,
): string {
  const option = options.find((o) => same(o.name, chosen.name));
  if (!option) throw new DomainError(`O produto não tem a opção ${chosen.name}`);
  const value = option.values.find((v) => same(v.value, chosen.value));
  if (!value) throw new DomainError(`"${chosen.value}" não é um valor de ${option.name}`);
  return value.id;
}

/** A nova ordem traz todas as fotos do produto, uma vez cada. */
export function assertCompleteOrder(current: string[], wanted: string[]): void {
  const unique = new Set(wanted);
  const complete =
    unique.size === wanted.length &&
    wanted.length === current.length &&
    current.every((id) => unique.has(id));
  if (!complete) {
    throw new DomainError('Informe todas as fotos do produto, uma vez cada, na nova ordem');
  }
}
