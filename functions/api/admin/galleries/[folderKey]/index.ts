import { validateGalleryDocument } from '../../../../_lib/gallery-domain';
import {
  adminHandler,
  fileDeletions,
  photoStoreFor,
  readJson,
  repositoryFor,
  routeParam,
} from '../../../../_lib/pages';

export const onRequestPut = adminHandler(async (context) => ({
  gallery: await repositoryFor(context.env).updateGallery(
    routeParam(context, 'folderKey'),
    validateGalleryDocument(await readJson(context.request)),
  ),
}));

export const onRequestDelete = adminHandler(async (context, identity) => {
  const repository = repositoryFor(context.env);
  const folderKey = routeParam(context, 'folderKey');
  const gallery = await repository.getAdminGallery(folderKey);
  const files = fileDeletions(context.env, await repository.photoFiles(folderKey));
  // Nejdřív soubory: když GitHub selže, galerie zůstane a mazání lze zopakovat.
  if (files.length > 0) {
    await photoStoreFor(context.env, identity).commit(
      `Smazat galerii ${gallery.title}`,
      files,
    );
  }
  await repository.deleteGallery(folderKey);
  return { ok: true };
});
