import { prepareImage } from './admin-images';

self.onmessage = async ({ data }: MessageEvent<{ id: number; file: Blob }>) => {
  try {
    self.postMessage({ id: data.id, image: await prepareImage(data.file) });
  } catch (error) {
    self.postMessage({ id: data.id, error: (error as Error).message });
  }
};
