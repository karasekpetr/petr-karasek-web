import {
  authenticateAdmin,
  jsonResponse,
  type PagesFunctionContext,
  readJson,
  repositoryFor,
  routeParam,
  withApiErrors,
} from '../../../_lib/pages';

export function onRequestPut(context: PagesFunctionContext): Promise<Response> {
  return withApiErrors(async () => {
    await authenticateAdmin(context);
    const gallery = await repositoryFor(context.env).updateGallery(
      routeParam(context, 'folderKey'),
      await readJson(context.request),
    );
    return jsonResponse({ gallery });
  });
}
