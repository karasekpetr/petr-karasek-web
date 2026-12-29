import { describe, expect, test } from 'vitest';

import { readImageInfo } from '../functions/_lib/image-info';
import { jpegBytes, webpBytes } from './helpers/images';

describe('rozpoznání obrázku podle obsahu', () => {
  test('přečte typ a rozměry WebP a JPEG', () => {
    expect(readImageInfo(webpBytes(2560, 1544))).toEqual({
      mimeType: 'image/webp',
      width: 2560,
      height: 1544,
    });
    expect(readImageInfo(jpegBytes(1200, 630))).toEqual({
      mimeType: 'image/jpeg',
      width: 1200,
      height: 630,
    });
  });

  test('přečte ztrátový i bezztrátový WebP bez rozšířené hlavičky', () => {
    const lossy = webpBytes(1, 1);
    lossy.set(new TextEncoder().encode('VP8 '), 12);
    lossy.set([0, 0, 0, 0x9d, 0x01, 0x2a, 0x00, 0x05, 0x53, 0x03], 20);
    expect(readImageInfo(lossy)).toMatchObject({ width: 1280, height: 851 });

    const lossless = webpBytes(1, 1);
    lossless.set(new TextEncoder().encode('VP8L'), 12);
    lossless[20] = 0x2f;
    new DataView(lossless.buffer).setUint32(21, 639 | (479 << 14), true);
    expect(readImageInfo(lossless)).toMatchObject({ width: 640, height: 480 });
  });

  test.each([
    ['prázdný soubor', new Uint8Array()],
    ['HTML', new TextEncoder().encode('<!doctype html><script>alert(1)</script>')],
    ['SVG', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')],
    ['useknutý WebP', webpBytes(10, 10).subarray(0, 20)],
    [
      'JPEG bez rozměrů',
      new Uint8Array([0xff, 0xd8, 0xff, 0xd9, 0, 0, 0, 0, 0, 0, 0, 0]),
    ],
  ])('odmítne %s', (_name, bytes) => {
    expect(readImageInfo(bytes)).toBeNull();
  });
});
