import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import { DomainError } from '../../../shared/errors/application-errors';

/** O maior lado da foto guardada. O front pede versões menores ao otimizador dele. */
export const MAX_SIDE_PX = 2_000;
/** Teto de pixels da foto recebida: um arquivo de poucos KB pode virar gigabytes ao abrir. */
export const MAX_INPUT_PIXELS = 40_000_000;
const TIMEOUT_SECONDS = 10;

// O sharp abre muitos formatos (SVG, TIFF, HEIF...), cada um com o seu leitor. Só estes três
// ficam ligados: o arquivo é reconhecido pelo conteúdo, e o Content-Type não decide nada.
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({
  operation: ['VipsForeignLoadJpegBuffer', 'VipsForeignLoadPngBuffer', 'VipsForeignLoadWebpBuffer'],
});

export interface ProcessedImage {
  data: Buffer;
  width: number;
  height: number;
}

@Injectable()
export class ImageProcessor {
  private readonly logger = new Logger('ImageProcessor');

  /**
   * Refaz a imagem em WebP. O arquivo guardado nunca é o recebido: o que vier escondido nele e os
   * metadados (EXIF, que pode ter o local da foto) ficam para trás.
   */
  async toWebp(input: Buffer): Promise<ProcessedImage> {
    try {
      const { data, info } = await sharp(input, {
        limitInputPixels: MAX_INPUT_PIXELS,
        autoOrient: true,
      })
        .resize({
          width: MAX_SIDE_PX,
          height: MAX_SIDE_PX,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality: 82 })
        .timeout({ seconds: TIMEOUT_SECONDS })
        .toBuffer({ resolveWithObject: true });
      return { data, width: info.width, height: info.height };
    } catch (error) {
      // Quase sempre é o arquivo, mas o prazo estourado e uma falha do sharp caem aqui também.
      this.logger.warn(
        `Imagem recusada: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new DomainError(
        `Não foi possível ler a imagem: envie JPEG, PNG ou WebP íntegro, de até ${MAX_INPUT_PIXELS / 1_000_000} megapixels`,
      );
    }
  }
}
