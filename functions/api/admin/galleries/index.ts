import { validateTitle } from '../../../_lib/gallery-domain';
import { adminHandler, readJson, repositoryFor } from '../../../_lib/pages';

export const onRequestPost = adminHandler(async ({ env, request }) => ({
  gallery: await repositoryFor(env).createGallery(
    validateTitle(await readJson(request)),
  ),
}));
