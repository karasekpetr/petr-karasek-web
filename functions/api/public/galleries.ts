import {
  jsonResponse,
  type PagesFunctionContext,
  repositoryFor,
  withApiErrors,
} from '../../_lib/pages';

export function onRequestGet(context: PagesFunctionContext): Promise<Response> {
  return withApiErrors(async () => {
    const galleries = await repositoryFor(context.env).getPublicGalleries();
    return jsonResponse({ galleries });
  });
}
