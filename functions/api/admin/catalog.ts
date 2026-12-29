import { adminHandler, repositoryFor } from '../../_lib/pages';

export const onRequestGet = adminHandler(async ({ env }, identity) => {
  const repository = repositoryFor(env);
  const [galleries, heroPhotoId] = await Promise.all([
    repository.getAdminCatalog(),
    repository.getHeroPhotoId(),
  ]);
  return {
    login: identity.login,
    testing: env.ENVIRONMENT === 'devel',
    heroPhotoId,
    galleries,
  };
});
