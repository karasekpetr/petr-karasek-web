import { isTiff, tiffToPng } from './admin-tiff';

export interface PreparedImage {
  full: Blob;
  thumb: Blob;
  /** Rozměry původní fotografie. */
  original: { width: number; height: number };
}

/** Na monitor stačí, na velký tisk ne; víc by se dalo zneužít. */
export const FULL_SIZE = 1600;
/** Náhled na výšku je v mřížce stejně široký jako na šířku, potřebuje víc bodů. */
export const THUMB_SIZE = { landscape: 800, portrait: 1000 };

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

interface OpenedImage {
  bitmap: ImageBitmap;
  width: number;
  height: number;
}

async function openImage(file: Blob): Promise<OpenedImage> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { bitmap, width: bitmap.width, height: bitmap.height };
  } catch {
    if (!(await isTiff(file))) {
      throw new Error(
        'tento formát prohlížeč neotevře, použijte JPEG, PNG, WebP nebo TIFF',
      );
    }
  }
  // Rezerva nad výslednou velikostí nechá poslední, jemné zmenšení na prohlížeči.
  const { png, width, height } = await tiffToPng(file, FULL_SIZE * 1.5);
  return { bitmap: await createImageBitmap(png), width, height };
}

/**
 * Zmenší fotografii a překódováním odstraní EXIF včetně polohy. Na server jde jen
 * výsledek, původní soubor počítač neopustí.
 */
export async function prepareImage(file: Blob): Promise<PreparedImage> {
  const { bitmap, width, height } = await openImage(file);
  try {
    const full = draw(bitmap, FULL_SIZE);
    const thumb = draw(
      full,
      width < height ? THUMB_SIZE.portrait : THUMB_SIZE.landscape,
    );
    return {
      full: await compress(full, 0.8),
      thumb: await compress(thumb, 0.75),
      original: { width, height },
    };
  } finally {
    bitmap.close();
  }
}
