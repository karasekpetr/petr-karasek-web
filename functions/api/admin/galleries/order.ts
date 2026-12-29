import { validateGalleryOrder } from '../../../_lib/gallery-domain';
import { adminHandler, readJson, repositoryFor } from '../../../_lib/pages';

export const onRequestPut = adminHandler(async ({ env, request }) => {
  const folderKeys = validateGalleryOrder(await readJson(request));
  await repositoryFor(env).updateGalleryOrder(folderKeys);
  return { folderKeys };
});
