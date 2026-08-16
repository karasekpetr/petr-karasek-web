import {
  authenticateAdmin,
  jsonResponse,
  type PagesFunctionContext,
  readJson,
  repositoryFor,
  withApiErrors,
} from '../../../_lib/pages';

export function onRequestPut(context: PagesFunctionContext): Promise<Response> {
  return withApiErrors(async () => {
    await authenticateAdmin(context);
    const folderKeys = await repositoryFor(context.env).updateGalleryOrder(
      await readJson(context.request),
    );
    return jsonResponse({ folderKeys });
  });
}
