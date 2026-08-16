export type GalleryStatus = 'draft' | 'published' | 'archived';

export interface AdminPhoto {
  id: string;
  filename: string;
  url: string | null;
  width: number | null;
  height: number | null;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | null;
  alt: string;
  caption: string | null;
  order: number;
  missing: boolean;
}

export interface AdminGallery {
  folderKey: string;
  title: string;
  introduction: string;
  coverFilename: string | null;
  order: number;
  status: GalleryStatus;
  purgeStaleMetadata?: boolean;
  configured: boolean;
  folderMissing: boolean;
  photos: AdminPhoto[];
  warnings: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function isAdminPhoto(value: unknown): value is AdminPhoto {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.filename === 'string' &&
    (value.url === null || typeof value.url === 'string') &&
    isNullableNumber(value.width) &&
    isNullableNumber(value.height) &&
    (value.mimeType === null ||
      value.mimeType === 'image/jpeg' ||
      value.mimeType === 'image/png' ||
      value.mimeType === 'image/webp') &&
    typeof value.alt === 'string' &&
    (value.caption === null || typeof value.caption === 'string') &&
    Number.isInteger(value.order) &&
    typeof value.missing === 'boolean'
  );
}

function isAdminGallery(value: unknown): value is AdminGallery {
  if (!isRecord(value)) return false;
  return (
    typeof value.folderKey === 'string' &&
    typeof value.title === 'string' &&
    typeof value.introduction === 'string' &&
    (value.coverFilename === null || typeof value.coverFilename === 'string') &&
    Number.isInteger(value.order) &&
    (value.status === 'draft' ||
      value.status === 'published' ||
      value.status === 'archived') &&
    typeof value.configured === 'boolean' &&
    typeof value.folderMissing === 'boolean' &&
    Array.isArray(value.photos) &&
    value.photos.every(isAdminPhoto) &&
    Array.isArray(value.warnings) &&
    value.warnings.every((warning) => typeof warning === 'string')
  );
}

export function parseAdminCatalog(value: unknown): AdminGallery[] {
  if (
    !isRecord(value) ||
    !Array.isArray(value.galleries) ||
    !value.galleries.every(isAdminGallery)
  ) {
    throw new Error('Katalog administrace má neplatný formát.');
  }
  return value.galleries;
}
