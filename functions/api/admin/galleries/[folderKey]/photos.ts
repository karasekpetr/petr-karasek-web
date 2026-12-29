import {
  validatePhotoIds,
  validateUploadedPhotos,
} from '../../../../_lib/gallery-domain';
import { describeNewPhotos } from '../../../../_lib/gallery-repository';
import {
  adminHandler,
  fileDeletions,
  photoFolder,
  photoStoreFor,
  readJson,
  repositoryFor,
  repositoryPath,
  routeParam,
} from '../../../../_lib/pages';

/** Neuhodnutelný název: soubor nezveřejněné galerie nelze najít zkoušením adres. */
function randomPhotoId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

export const onRequestPost = adminHandler(async (context, identity) => {
  const repository = repositoryFor(context.env);
  const folderKey = routeParam(context, 'folderKey');
  const uploaded = validateUploadedPhotos(await readJson(context.request));
  const gallery = await repository.getAdminGallery(folderKey);
  const photos = describeNewPhotos(
    photoFolder(context.env, folderKey),
    uploaded,
    randomPhotoId,
  );
  await photoStoreFor(context.env, identity).commit(
    `Přidat fotografie do galerie ${gallery.title} (${photos.length})`,
    photos.flatMap((photo, index) => [
      { path: repositoryPath(photo.filePath), sha: uploaded[index].full.sha },
      { path: repositoryPath(photo.thumbPath), sha: uploaded[index].thumb.sha },
    ]),
  );
  return { gallery: await repository.addPhotos(folderKey, photos) };
});

export const onRequestDelete = adminHandler(async (context, identity) => {
  const repository = repositoryFor(context.env);
  const folderKey = routeParam(context, 'folderKey');
  const ids = validatePhotoIds(await readJson(context.request));
  const gallery = await repository.getAdminGallery(folderKey);
  const files = fileDeletions(context.env, await repository.photoFiles(folderKey, ids));
  if (files.length > 0) {
    await photoStoreFor(context.env, identity).commit(
      `Smazat fotografie z galerie ${gallery.title} (${files.length / 2})`,
      files,
    );
  }
  return { gallery: await repository.deletePhotos(folderKey, ids) };
});
