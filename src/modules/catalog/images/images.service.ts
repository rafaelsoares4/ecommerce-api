import { Injectable, Logger } from '@nestjs/common';
import { randomUUIDv7 } from 'node:crypto';
import { ApplicationError, NotFoundError } from '../../../shared/errors/application-errors';
import { ProductsRepository, type ProductsQueries } from '../products/products.repository';
import { ImageProcessor } from './image-processor';
import {
  assertCanAddImage,
  assertCompleteOrder,
  findOptionValueId,
  imageKey,
  type ImageOption,
} from './image-rules';
import { ImageStorage } from './image-storage';

/** Fotos do produto. Cada operação devolve o id do produto, para o controller mostrá-lo atualizado. */
@Injectable()
export class ImagesService {
  private readonly logger = new Logger('ImagesService');

  constructor(
    private readonly products: ProductsRepository,
    private readonly processor: ImageProcessor,
    private readonly storage: ImageStorage,
  ) {}

  /**
   * Grava o arquivo antes da linha: se algo falhar no meio, sobra um arquivo sem dono, e nunca uma
   * foto quebrada na vitrine. A conversão e o envio ficam fora da transação, que seguraria uma
   * conexão do banco e a trava do produto por segundos.
   */
  async add(
    productId: string,
    file: Buffer,
    input: { alt: string; option?: ImageOption },
  ): Promise<string> {
    // Recusa cedo, antes de converter; a conferência que vale é a de dentro da transação.
    const product = await this.products.findStatus(productId);
    if (!product) throw new NotFoundError('Produto não encontrado');
    assertCanAddImage(product.status, await this.products.countImages(productId));
    const optionValueId = await this.resolveOption(this.products, productId, input.option);

    const image = await this.processor.toWebp(file);
    const id = randomUUIDv7();
    const key = imageKey(productId, id);
    await this.storage.save(key, image.data);

    try {
      await this.products.inTransaction(async (tx) => {
        const locked = await tx.lockProduct(productId);
        if (!locked) throw new NotFoundError('Produto não encontrado');
        assertCanAddImage(locked.status, await tx.countImages(productId));
        await tx.addImage({
          id,
          productId,
          optionValueId,
          alt: input.alt,
          width: image.width,
          height: image.height,
        });
      });
    } catch (error) {
      // Recusa nossa: a linha com certeza não existe. Num erro do banco ela pode existir (a conexão
      // caiu depois do COMMIT), e apagar o arquivo deixaria a foto quebrada na vitrine.
      if (error instanceof ApplicationError) await this.storage.discard(key);
      else this.logger.error(`Arquivo talvez sem dono em ${key}: a gravação no banco falhou`);
      throw error;
    }
    return productId;
  }

  async update(id: string, input: { alt?: string; option?: ImageOption | null }): Promise<string> {
    const { productId } = await this.mustFind(this.products, id);
    const updated = await this.products.updateImage(id, {
      alt: input.alt,
      // undefined não mexe; null tira a ligação com a opção.
      optionValueId:
        input.option === undefined
          ? undefined
          : await this.resolveOption(this.products, productId, input.option),
    });
    if (!updated) throw new NotFoundError('Foto não encontrada');
    return productId;
  }

  async reorder(productId: string, imageIds: string[]): Promise<string> {
    await this.products.inTransaction(async (tx) => {
      if (!(await tx.lockProduct(productId))) throw new NotFoundError('Produto não encontrado');
      assertCompleteOrder(await tx.listImageIds(productId), imageIds);
      await tx.setImageOrder(productId, imageIds);
    });
    return productId;
  }

  /** A linha sai primeiro, e o arquivo depois: a vitrine nunca aponta para um arquivo apagado. */
  async remove(id: string): Promise<string> {
    const productId = await this.products.inTransaction(async (tx) => {
      const image = await this.mustFind(tx, id);
      // Na mesma fila do envio e da reordenação, que contam as fotos do produto.
      await tx.lockProduct(image.productId);
      if (!(await tx.deleteImage(id))) throw new NotFoundError('Foto não encontrada');
      return image.productId;
    });
    await this.storage.discard(imageKey(productId, id));
    return productId;
  }

  private async mustFind(db: ProductsQueries, id: string): Promise<{ productId: string }> {
    const image = await db.findImage(id);
    if (!image) throw new NotFoundError('Foto não encontrada');
    return image;
  }

  private async resolveOption(
    db: ProductsQueries,
    productId: string,
    option: ImageOption | null | undefined,
  ): Promise<string | null> {
    return option ? findOptionValueId(await db.findOptions(productId), option) : null;
  }
}
