import type { PagesFunctionContext } from './_lib/pages';
import { galleryShareMeta, servePage } from './_lib/share-meta';

export function onRequestGet(context: PagesFunctionContext): Promise<Response> {
  return servePage(context, async (repository, url) => {
    const gallery = await repository.getPublicGallery(
      url.searchParams.get('slug') ?? '',
    );
    return { share: gallery && galleryShareMeta(gallery) };
  });
}
