import { ApiError } from '../../_lib/errors';
import { readImageInfo } from '../../_lib/image-info';
import { adminHandler, photoStoreFor } from '../../_lib/pages';

const MAX_FILE_BYTES = 8 * 1024 * 1024;

/** Přijme jeden zmenšený obrázek. Do galerie ho zařadí až následný společný commit. */
export const onRequestPost = adminHandler(async ({ env, request }, identity) => {
  const tooLarge = new ApiError(413, 'Fotografie je i po zmenšení příliš velká.');
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_FILE_BYTES)
    throw tooLarge;
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MAX_FILE_BYTES) throw tooLarge;
  const info = readImageInfo(bytes);
  if (!info) throw new ApiError(400, 'Soubor není platný obrázek WebP nebo JPEG.');
  return { sha: await photoStoreFor(env, identity).createBlob(bytes), ...info };
});
