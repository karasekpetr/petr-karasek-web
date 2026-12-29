export interface PublicPhoto {
  id: string;
  url: string;
  width: number;
  height: number;
  thumbUrl: string;
  alt: string;
  caption?: string;
}

export interface PublicGallery {
  folderKey: string;
  title: string;
  introduction: string;
  cover: PublicPhoto;
  photos: PublicPhoto[];
}

export interface PublicCatalog {
  galleries: PublicGallery[];
  /** Fotografie v záhlaví úvodní stránky. */
  hero: PublicPhoto | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isPublicPhoto(value: unknown): value is PublicPhoto {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.url === 'string' &&
    isPositiveNumber(value.width) &&
    isPositiveNumber(value.height) &&
    typeof value.thumbUrl === 'string' &&
    typeof value.alt === 'string' &&
    (value.caption === undefined || typeof value.caption === 'string')
  );
}

export function isPublicGallery(value: unknown): value is PublicGallery {
  if (!isRecord(value)) return false;
  return (
    typeof value.folderKey === 'string' &&
    typeof value.title === 'string' &&
    typeof value.introduction === 'string' &&
    isPublicPhoto(value.cover) &&
    Array.isArray(value.photos) &&
    value.photos.every(isPublicPhoto)
  );
}

export function parsePublicCatalog(value: unknown): PublicCatalog {
  if (
    !isRecord(value) ||
    !Array.isArray(value.galleries) ||
    !value.galleries.every(isPublicGallery)
  ) {
    throw new Error('Veřejný katalog galerií má neplatný formát.');
  }
  return {
    galleries: value.galleries,
    hero: isPublicPhoto(value.hero) ? value.hero : null,
  };
}

export function parsePublicGallery(value: unknown): PublicGallery {
  if (!isRecord(value) || !isPublicGallery(value.gallery)) {
    throw new Error('Metadata galerie mají neplatný formát.');
  }
  return value.gallery;
}
