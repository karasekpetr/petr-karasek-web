import type { PagesFunctionContext } from './_lib/pages';
import { servePage } from './_lib/share-meta';

export function onRequestGet(context: PagesFunctionContext): Promise<Response> {
  return servePage(context, async (repository) => ({
    texts: await repository.getSiteTexts(),
  }));
}
