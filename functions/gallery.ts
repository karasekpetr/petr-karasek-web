import type { PagesFunctionContext } from './_lib/pages';
import { galleryShareMeta, pageWithShareMeta } from './_lib/share-meta';

export function onRequestGet(context: PagesFunctionContext): Promise<Response> {
  return pageWithShareMeta(context, async (repository, url) => {
    const gallery = await repository.getPublicGallery(
      url.searchParams.get('slug') ?? '',
    );
    return gallery && galleryShareMeta(gallery);
  });
}
