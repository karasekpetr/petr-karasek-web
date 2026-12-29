import { adminHandler, repositoryFor } from '../../_lib/pages';
import { publishDeployedPhotos } from '../../_lib/pending-photos';

export const onRequestPost = adminHandler(async ({ env }) => ({
  ready: await publishDeployedPhotos(repositoryFor(env)),
}));
