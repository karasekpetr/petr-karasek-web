import { prepareImage, type PreparedImage } from './admin-images';

interface Waiting {
  file: Blob;
  resolve: (image: PreparedImage | Promise<PreparedImage>) => void;
  reject: (error: Error) => void;
}

type Reply = { id: number; image: PreparedImage } | { id: number; error: string };

let worker: Worker | null | undefined;
let lastId = 0;
const waiting = new Map<number, Waiting>();

function startWorker(): Worker | null {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  const started = new Worker(new URL('./admin-image-worker.ts', import.meta.url), {
    type: 'module',
  });
  started.onmessage = ({ data }: MessageEvent<Reply>) => {
    const request = waiting.get(data.id);
    waiting.delete(data.id);
    if ('image' in data) request?.resolve(data.image);
    else request?.reject(new Error(data.error));
  };
  started.onerror = () => {
    // Vlákno se nespustilo nebo spadlo; rozdělané i další fotky zpracuje stránka.
    worker = null;
    for (const request of waiting.values()) request.resolve(prepareImage(request.file));
    waiting.clear();
  };
  return started;
}

/** Zmenší fotografii ve vlastním vlákně, aby stránka při velkých fotkách nezamrzala. */
export function prepareInBackground(file: Blob): Promise<PreparedImage> {
  worker ??= worker === null ? null : startWorker();
  if (!worker) return prepareImage(file);
  const target = worker;
  return new Promise((resolve, reject) => {
    lastId += 1;
    waiting.set(lastId, { file, resolve, reject });
    target.postMessage({ id: lastId, file });
  });
}
