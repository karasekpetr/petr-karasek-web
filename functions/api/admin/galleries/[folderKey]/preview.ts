import { ApiError } from '../../../../_lib/errors';
import { adminHandler, repositoryFor, routeParam } from '../../../../_lib/pages';

/** Galerie ve stejné podobě jako na webu, ale i nepublikovaná. */
export const onRequestGet = adminHandler(async (context) => {
  const gallery = await repositoryFor(context.env).getPreviewGallery(
    routeParam(context, 'folderKey'),
  );
  if (!gallery) throw new ApiError(404, 'Galerie zatím nemá nasazené fotografie.');
  return { gallery };
});
