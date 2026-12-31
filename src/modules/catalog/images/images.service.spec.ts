import { DomainError } from '../../../shared/errors/application-errors';
import type { ProductsQueries, ProductsRepository } from '../products/products.repository';
import type { ImageProcessor } from './image-processor';
import type { ImageStorage } from './image-storage';
import { ImagesService } from './images.service';

/** Só o que os e2e não alcançam: o que acontece com o arquivo quando a gravação no banco falha. */
describe('ImagesService: falha depois de guardar o arquivo', () => {
  const addWith = async (failure: Error) => {
    const discarded: string[] = [];
    const saved: string[] = [];
    const db = {
      findStatus: () => Promise.resolve({ status: 'ACTIVE' }),
      countImages: () => Promise.resolve(0),
      inTransaction: () => Promise.reject(failure),
    } as unknown as ProductsQueries & ProductsRepository;
    const processor = {
      toWebp: () => Promise.resolve({ data: Buffer.from('webp'), width: 1, height: 1 }),
    } as unknown as ImageProcessor;
    const storage = {
      save: (key: string) => Promise.resolve(void saved.push(key)),
      discard: (key: string) => Promise.resolve(void discarded.push(key)),
    } as unknown as ImageStorage;
    const service = new ImagesService(db, processor, storage);
    const log = jest.spyOn(service['logger'], 'error').mockImplementation();

    await expect(service.add('produto', Buffer.from('foto'), { alt: 'Foto' })).rejects.toBe(
      failure,
    );
    return { saved, discarded, logged: log.mock.calls.flat() };
  };

  it('recusa da regra: a linha não existe, e o arquivo é apagado', async () => {
    const { saved, discarded } = await addWith(new DomainError('máximo de fotos'));
    expect(discarded).toEqual(saved);
  });

  it('erro do banco: a linha pode ter sido gravada, então o arquivo fica, e vai para o log', async () => {
    const { saved, discarded, logged } = await addWith(new Error('conexão perdida no COMMIT'));
    expect(discarded).toEqual([]);
    expect(logged.join()).toContain(saved[0]);
  });
});
