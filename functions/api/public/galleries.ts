import {
  jsonResponse,
  type PagesFunctionContext,
  repositoryFor,
  withApiErrors,
} from '../../_lib/pages';
import { publishDeployedPhotos } from '../../_lib/pending-photos';

export function onRequestGet(context: PagesFunctionContext): Promise<Response> {
  return withApiErrors(async () => {
    const repository = repositoryFor(context.env);
    // Dokončí zveřejnění i tehdy, když správce po nahrání administraci zavřel.
    context.waitUntil?.(publishDeployedPhotos(repository));
    return jsonResponse({ galleries: await repository.getPublicGalleries() });
  });
}
