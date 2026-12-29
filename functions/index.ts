import type { PagesFunctionContext } from './_lib/pages';
import { pageWithShareMeta } from './_lib/share-meta';

export function onRequestGet(context: PagesFunctionContext): Promise<Response> {
  return pageWithShareMeta(context, async (repository) => {
    const [first] = await repository.getPublicGalleries();
    return first
      ? {
          title: 'Petr Karásek — Fotografické portfolio',
          description: 'Fotografie krajiny, setkání a tichých míst mezi nimi.',
          image: first.cover.url,
          preload: true,
        }
      : null;
  });
}
