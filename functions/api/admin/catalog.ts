import { adminHandler, repositoryFor } from '../../_lib/pages';
import { editableTexts } from '../../_lib/site-texts';

export const onRequestGet = adminHandler(async ({ env }, identity) => {
  const repository = repositoryFor(env);
  const [galleries, heroPhotoId, texts] = await Promise.all([
    repository.getAdminCatalog(),
    repository.getHeroPhotoId(),
    repository.getSiteTexts(),
  ]);
  return {
    login: identity.login,
    testing: env.ENVIRONMENT === 'devel',
    heroPhotoId,
    texts: editableTexts(texts),
    galleries,
  };
});
