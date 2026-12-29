import type { PagesFunctionContext } from './_lib/pages';
import { pageWithShareMeta } from './_lib/share-meta';

export function onRequestGet(context: PagesFunctionContext): Promise<Response> {
  return pageWithShareMeta(context, async (repository) => {
    const { hero } = await repository.getPublicCatalog();
    return hero
      ? {
          title: 'Petr Karásek — Fotografické portfolio',
          description: 'Fotografie krajiny, setkání a tichých míst mezi nimi.',
          image: hero.url,
          preload: true,
        }
      : null;
  });
}
