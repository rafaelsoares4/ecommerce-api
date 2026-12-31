import sharp from 'sharp';
import { DomainError } from '../../../shared/errors/application-errors';
import { ImageProcessor, MAX_SIDE_PX } from './image-processor';

const solid = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#1040ff' } });

describe('ImageProcessor', () => {
  const processor = new ImageProcessor();

  it.each(['jpeg', 'png', 'webp'] as const)('converte %s para WebP', async (format) => {
    const input = await solid(300, 200).toFormat(format).toBuffer();

    const image = await processor.toWebp(input);

    expect((await sharp(image.data).metadata()).format).toBe('webp');
    expect(image).toMatchObject({ width: 300, height: 200 });
  });

  it('reduz a foto grande, mantendo a proporção, e não aumenta a pequena', async () => {
    const big = await processor.toWebp(await solid(4000, 1000).jpeg().toBuffer());
    expect(big).toMatchObject({ width: MAX_SIDE_PX, height: 500 });
  });

  it('remove os metadados e deixa a foto de pé', async () => {
    const input = await solid(300, 200)
      .withExif({ IFD0: { Copyright: 'segredo-no-exif' } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    expect((await sharp(input).metadata()).exif).toBeDefined();

    const image = await processor.toWebp(input);

    const metadata = await sharp(image.data).metadata();
    expect(metadata.exif).toBeUndefined();
    expect(metadata.orientation).toBeUndefined();
    // Orientação 6: a câmera gravou deitada; de pé, os lados trocam.
    expect(image).toMatchObject({ width: 200, height: 300 });
  });

  it('descarta o que vier escondido depois da imagem', async () => {
    const input = Buffer.concat([
      await solid(50, 50).png().toBuffer(),
      Buffer.from('<script>alert(1)</script>'),
    ]);

    const image = await processor.toWebp(input);

    expect(image.data.includes('<script>')).toBe(false);
  });

  it('recusa outros formatos, mesmo os que o sharp sabe abrir', async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
    );
    const tiff = await solid(10, 10).tiff().toBuffer();
    const gif = await solid(10, 10).gif().toBuffer();
    for (const input of [svg, tiff, gif, Buffer.from('não é imagem'), Buffer.alloc(0)]) {
      await expect(processor.toWebp(input)).rejects.toThrow(DomainError);
    }
  });

  it('recusa imagem cortada e imagem pequena no disco que abre gigante', async () => {
    const whole = await solid(400, 400).jpeg().toBuffer();
    await expect(processor.toWebp(whole.subarray(0, whole.length / 2))).rejects.toThrow(
      DomainError,
    );

    const bomb = await solid(8000, 6000).png().toBuffer();
    expect(bomb.length).toBeLessThan(1024 * 1024);
    await expect(processor.toWebp(bomb)).rejects.toThrow(/megapixels/);
  });
});
