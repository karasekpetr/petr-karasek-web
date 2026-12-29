import { adminHandler, repositoryFor } from '../../_lib/pages';

export const onRequestGet = adminHandler(async ({ env }, identity) => ({
  login: identity.login,
  testing: env.ENVIRONMENT === 'devel',
  galleries: await repositoryFor(env).getAdminCatalog(),
}));
