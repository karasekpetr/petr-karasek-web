export interface PublicPhoto {
  id: string;
  filename: string;
  url: string;
  width: number;
  height: number;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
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
    typeof value.filename === 'string' &&
    typeof value.url === 'string' &&
    isPositiveNumber(value.width) &&
    isPositiveNumber(value.height) &&
    (value.mimeType === 'image/jpeg' ||
      value.mimeType === 'image/png' ||
      value.mimeType === 'image/webp') &&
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

export function parsePublicGalleries(value: unknown): PublicGallery[] {
  if (
    !isRecord(value) ||
    !Array.isArray(value.galleries) ||
    !value.galleries.every(isPublicGallery)
  ) {
    throw new Error('Veřejný katalog galerií má neplatný formát.');
  }
  return value.galleries;
}

export function parsePublicGallery(value: unknown): PublicGallery {
  if (!isRecord(value) || !isPublicGallery(value.gallery)) {
    throw new Error('Metadata galerie mají neplatný formát.');
  }
  return value.gallery;
}
