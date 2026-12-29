export interface PreparedImage {
  full: Blob;
  thumb: Blob;
}

const FULL_SIZE = 2560;
const THUMB_SIZE = 1280;

export function fitInside(
  width: number,
  height: number,
  maximum: number,
): { width: number; height: number } {
  const scale = Math.min(1, maximum / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

type Canvas = HTMLCanvasElement | OffscreenCanvas;

function createCanvas(width: number, height: number): Canvas {
  // Ve vedlejším vlákně není document, starší prohlížeče zase neznají OffscreenCanvas.
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  return Object.assign(document.createElement('canvas'), { width, height });
}

function draw(source: ImageBitmap | Canvas, maximum: number): Canvas {
  const { width, height } = fitInside(source.width, source.height, maximum);
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d') as
    CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!context) throw new Error('Prohlížeč neumí obrázek zpracovat.');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, width, height);
  return canvas;
}

function encode(canvas: Canvas, type: string, quality: number): Promise<Blob | null> {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type, quality });
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

async function compress(canvas: Canvas, quality: number): Promise<Blob> {
  const webp = await encode(canvas, 'image/webp', quality);
  if (webp?.type === 'image/webp') return webp;
  // Safari WebP zapisovat neumí a tiše vrátí PNG, proto záložní JPEG.
  const jpeg = await encode(canvas, 'image/jpeg', quality);
  if (!jpeg) throw new Error('Prohlížeč neumí obrázek zpracovat.');
  return jpeg;
}

/** Zmenší fotografii a překódováním odstraní EXIF včetně polohy. */
export async function prepareImage(file: Blob): Promise<PreparedImage> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('tento formát prohlížeč neotevře, použijte JPEG, PNG nebo WebP');
  }
  try {
    const full = draw(bitmap, FULL_SIZE);
    const thumb = draw(full, THUMB_SIZE);
    return { full: await compress(full, 0.86), thumb: await compress(thumb, 0.8) };
  } finally {
    bitmap.close();
  }
}
