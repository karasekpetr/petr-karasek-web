import {
  jsonResponse,
  type PagesFunctionContext,
  repositoryFor,
  routeParam,
  withApiErrors,
} from '../../../_lib/pages';

export function onRequestGet(context: PagesFunctionContext): Promise<Response> {
  return withApiErrors(async () => {
    const gallery = await repositoryFor(context.env).getPublicGallery(
      routeParam(context, 'folderKey'),
    );
    if (!gallery) return jsonResponse({ error: 'Galerie nebyla nalezena.' }, 404);
    return jsonResponse({ gallery });
  });
}
