import sharp from 'sharp';
import { describe, expect, test } from 'vitest';

import { isTiff, tiffToPng } from '../src/admin-tiff';
import { type TiffOptions, writeTiff } from './helpers/tiff';

const WIDTH = 97;
const HEIGHT = 61;
/** Přechody se šumem, aby se projevila každá chyba v kompresi i pořadí bodů. */
const pixels = Array.from({ length: WIDTH * HEIGHT * 3 }, (_, index) => {
  const point = Math.floor(index / 3);
  const x = point % WIDTH;
  const y = Math.floor(point / WIDTH);
  return [x * 2, y * 4, (x * y * 7) % 256][index % 3];
});
const source = () =>
  sharp(Uint8Array.from(pixels), {
    raw: { width: WIDTH, height: HEIGHT, channels: 3 },
  });
const convert = async (file: Uint8Array, minimum = 10_000) => {
  const result = await tiffToPng(new Blob([new Uint8Array(file)]), minimum);
  const png = Buffer.from(await result.png.arrayBuffer());
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  return { ...result, data: [...data], info, metadata: await sharp(png).metadata() };
};
const small = (change: Partial<TiffOptions> = {}): TiffOptions => ({
  width: WIDTH,
  height: HEIGHT,
  samples: pixels,
  rowsPerStrip: 16,
  ...change,
});

describe('převod TIFF', () => {
  test.each([
    ['bez komprese', { compression: 'none' }],
    ['LZW', { compression: 'lzw', predictor: 'none' }],
    ['LZW s prediktorem', { compression: 'lzw', predictor: 'horizontal' }],
    ['ZIP s prediktorem', { compression: 'deflate', predictor: 'horizontal' }],
    ['PackBits', { compression: 'packbits', predictor: 'none' }],
    ['dlaždice', { compression: 'lzw', tile: true, tileWidth: 32, tileHeight: 32 }],
  ] as const)('%s zachová každý bod', async (_name, options) => {
    const file = await source().tiff(options).toBuffer();
    expect(await isTiff(new Blob([new Uint8Array(file)]))).toBe(true);
    const result = await convert(file);
    expect([result.width, result.height]).toEqual([WIDTH, HEIGHT]);
    expect(result.data).toEqual(pixels);
  });

  test('velký soubor LZW projde i přes vyčerpání slovníku', async () => {
    const width = 700;
    const noise = Uint8Array.from({ length: width * 500 * 3 }, (_, index) =>
      Math.floor(((index * 16807) % 2147483647) / (1 + (index % 7))),
    );
    const raw = { width, height: 500, channels: 3 } as const;
    const file = await sharp(noise, { raw })
      .tiff({ compression: 'lzw', predictor: 'none' })
      .toBuffer();
    const { data } = await convert(file);
    expect(Buffer.from(data).equals(Buffer.from(noise))).toBe(true);
  });

  test.each([
    ['16 bitů', { bits: 16 }],
    ['16 bitů z Macu', { bits: 16, bigEndian: true, predictor: true, zip: true }],
    ['oddělené kanály', { planar: true, bits: 16, bigEndian: true }],
    ['oddělené kanály ZIP', { planar: true, predictor: true, zip: true }],
  ] as const)('%s převede na 8 bitů', async (_name, change) => {
    const samples = 'bits' in change ? pixels.map((value) => value * 257) : pixels;
    const { data } = await convert(writeTiff(small({ ...change, samples })));
    expect(data).toEqual(pixels);
  });

  test('průhlednost a výběry z Photoshopu ignoruje', async () => {
    const samples = Array.from({ length: WIDTH * HEIGHT }, (_, point) => [
      ...pixels.slice(point * 3, point * 3 + 3),
      point % 256,
    ]).flat();
    const file = writeTiff(small({ samples, samplesPerPixel: 4, tags: { 338: [0] } }));
    expect((await convert(file)).data).toEqual(pixels);
  });

  test('černobílou fotografii i inverzní zápis převede na odstíny šedi', async () => {
    const samples = pixels.filter((_, index) => index % 3 === 0);
    const gray = samples.flatMap((value) => [value, value, value]);
    const options = small({ samples, samplesPerPixel: 1, photometric: 1 });
    expect((await convert(writeTiff(options))).data).toEqual(gray);
    const inverted = { ...options, samples: samples.map((value) => 255 - value) };
    expect((await convert(writeTiff({ ...inverted, photometric: 0 }))).data).toEqual(
      gray,
    );
  });

  test.each([1, 2, 3, 4, 5, 6, 7, 8])('otočení %i se projeví', async (orientation) => {
    const file = writeTiff(small({ tags: { 274: [orientation] } }));
    const upright = await source()
      .withMetadata({ orientation })
      .tiff({ compression: 'none' })
      .toBuffer();
    const { data, info } = await sharp(upright)
      .autoOrient()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const result = await convert(file);
    expect([result.width, result.height]).toEqual([info.width, info.height]);
    expect(result.data).toEqual([...data]);
  });

  test('velkou fotografii zprůměruje, ne pod zadané minimum', async () => {
    const samples = Array.from({ length: 40 * 30 }, (_, point) =>
      point % 2 ? [255, 100, 0] : [1, 100, 0],
    ).flat();
    const file = writeTiff({ width: 40, height: 30, samples });
    const result = await convert(file, 15);
    expect([result.info.width, result.info.height]).toEqual([20, 15]);
    expect([result.width, result.height]).toEqual([40, 30]);
    expect(new Set(result.data)).toEqual(new Set([128, 100, 0]));
  });

  test('barevný profil přenese, aby barvy seděly', async () => {
    const file = await source()
      .withIccProfile('p3')
      .tiff({ compression: 'lzw' })
      .toBuffer();
    const { icc } = await sharp(file).metadata();
    const result = await convert(file);
    expect(result.metadata.icc?.equals(icc!)).toBe(true);
  });

  test('co převést neumí, odmítne se srozumitelným důvodem', async () => {
    const samples = Array.from({ length: 16 }, () => 1);
    const cmyk = { width: 2, height: 2, samples, samplesPerPixel: 4, photometric: 5 };
    await expect(convert(writeTiff(cmyk))).rejects.toThrow(
      /CMYK.*uložte TIFF v barvách RGB/,
    );
    const jpeg = await source().tiff({ compression: 'jpeg' }).toBuffer();
    await expect(convert(jpeg)).rejects.toThrow(/uložte TIFF/);
    // Fotoaparáty ukládají do souborů RAW jen malý náhled.
    const raw = writeTiff(small({ tags: { 254: [1] } }));
    await expect(convert(raw)).rejects.toThrow('neobsahuje celou fotografii');
  });

  test('poškozený soubor ohlásí a nezacyklí se', async () => {
    const file = writeTiff(small({ zip: true }));
    for (const length of [6, 9, 200, file.length - 40]) {
      await expect(convert(file.slice(0, length))).rejects.toThrow('poškozený');
    }
    expect(await isTiff(new Blob(['II']))).toBe(false);
  });
});
