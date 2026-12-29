import type { GalleryRepository } from './gallery-repository';

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

/** Dva dotazy na fotografii; Worker zdarma smí poslat 50 požadavků. */
const CHECKED_AT_ONCE = 20;

const defaultFetch: Fetcher = (input, init) => fetch(input, init);

/**
 * Nahraná fotografie je veřejná, až ji Cloudflare nasadí z repozitáře. Ověří čekající
 * fotografie a ty dostupné označí, aby web nikdy neukázal rozbitý obrázek.
 */
export async function publishDeployedPhotos(
  repository: GalleryRepository,
  fetcher: Fetcher = defaultFetch,
): Promise<string[]> {
  const pending = await repository.pendingPhotos(CHECKED_AT_ONCE);
  const available = async (url: string) => {
    try {
      const response = await fetcher(url, { method: 'HEAD', cache: 'no-store' });
      return (
        response.ok && (response.headers.get('Content-Type') ?? '').startsWith('image/')
      );
    } catch {
      return false;
    }
  };
  const checked = await Promise.all(
    pending.map(async (photo) => ({
      id: photo.id,
      ready: (await Promise.all(photo.urls.map(available))).every(Boolean),
    })),
  );
  const ready = checked.filter((photo) => photo.ready).map((photo) => photo.id);
  if (ready.length > 0) await repository.markReady(ready);
  return ready;
}
