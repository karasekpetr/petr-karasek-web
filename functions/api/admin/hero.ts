import { validateHeroPhoto } from '../../_lib/gallery-domain';
import { adminHandler, readJson, repositoryFor } from '../../_lib/pages';

export const onRequestPut = adminHandler(async ({ env, request }) => {
  const heroPhotoId = validateHeroPhoto(await readJson(request));
  await repositoryFor(env).updateHeroPhoto(heroPhotoId);
  return { heroPhotoId };
});
