/** Hlavička WebP ve formátu VP8X; pro čtení rozměrů víc není potřeba. */
export function webpBytes(width: number, height: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(40);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode('RIFF'), 0);
  view.setUint32(4, 32, true);
  bytes.set(new TextEncoder().encode('WEBPVP8X'), 8);
  view.setUint32(16, 10, true);
  view.setUint16(24, (width - 1) & 0xffff, true);
  bytes[26] = (width - 1) >> 16;
  view.setUint16(27, (height - 1) & 0xffff, true);
  bytes[29] = (height - 1) >> 16;
  return bytes;
}

export function jpegBytes(width: number, height: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(40);
  const view = new DataView(bytes.buffer);
  // SOI, krátký segment APP1 a za ním SOF2 s rozměry
  bytes.set([
    0xff, 0xd8, 0xff, 0xe1, 0x00, 0x06, 1, 2, 3, 4, 0xff, 0xc2, 0x00, 0x11, 8,
  ]);
  view.setUint16(15, height);
  view.setUint16(17, width);
  return bytes;
}
