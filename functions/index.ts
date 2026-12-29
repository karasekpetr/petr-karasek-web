import type { PagesFunctionContext } from './_lib/pages';
import { servePage } from './_lib/share-meta';
import { SITE_TEXTS } from './_lib/site-texts';

export function onRequestGet(context: PagesFunctionContext): Promise<Response> {
  return servePage(context, async (repository) => {
    const [{ hero }, texts] = await Promise.all([
      repository.getPublicCatalog(),
      repository.getSiteTexts(),
    ]);
    return {
      texts,
      share: hero && {
        title: 'Petr Karásek — Fotografické portfolio',
        description: texts['home-lead'] ?? SITE_TEXTS['home-lead'].original,
        image: hero.url,
        preload: true,
      },
    };
  });
}
