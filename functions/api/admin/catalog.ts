import {
  authenticateAdmin,
  jsonResponse,
  type PagesFunctionContext,
  repositoryFor,
  withApiErrors,
} from '../../_lib/pages';

export function onRequestGet(context: PagesFunctionContext): Promise<Response> {
  return withApiErrors(async () => {
    await authenticateAdmin(context);
    const galleries = await repositoryFor(context.env).getAdminCatalog();
    return jsonResponse({ galleries });
  });
}
