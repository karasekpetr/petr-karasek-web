export type GalleryStatus = 'draft' | 'published' | 'archived';

export interface AdminPhoto {
  id: string;
  name: string;
  thumbUrl: string;
  width: number;
  height: number;
  alt: string;
  caption: string;
  /** false, dokud se nahraný soubor nenasadí na web */
  ready: boolean;
}

export interface AdminGallery {
  folderKey: string;
  title: string;
  introduction: string;
  status: GalleryStatus;
  coverPhotoId: string | null;
  photos: AdminPhoto[];
}

/** Text stránky, který lze změnit. */
export interface AdminText {
  value: string;
  /** Znění, které se vrátí po vymazání */
  original: string;
  max: number;
}

export interface AdminCatalog {
  login: string;
  /** true na testovacím webu, kde změny neovlivní ostrý */
  testing: boolean;
  /** Fotografie vybraná do záhlaví webu, null = úvodní fotka první galerie */
  heroPhotoId: string | null;
  texts: Record<string, AdminText>;
  galleries: AdminGallery[];
}

export interface UploadedFile {
  sha: string;
  width: number;
  height: number;
  mimeType: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAdminPhoto(value: unknown): value is AdminPhoto {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.thumbUrl === 'string' &&
    typeof value.width === 'number' &&
    typeof value.height === 'number' &&
    typeof value.alt === 'string' &&
    typeof value.caption === 'string' &&
    typeof value.ready === 'boolean'
  );
}

function isAdminGallery(value: unknown): value is AdminGallery {
  return (
    isRecord(value) &&
    typeof value.folderKey === 'string' &&
    typeof value.title === 'string' &&
    typeof value.introduction === 'string' &&
    (value.status === 'draft' ||
      value.status === 'published' ||
      value.status === 'archived') &&
    (value.coverPhotoId === null || typeof value.coverPhotoId === 'string') &&
    Array.isArray(value.photos) &&
    value.photos.every(isAdminPhoto)
  );
}

function isAdminText(value: unknown): value is AdminText {
  return (
    isRecord(value) &&
    typeof value.value === 'string' &&
    typeof value.original === 'string' &&
    typeof value.max === 'number'
  );
}

export function parseAdminCatalog(value: unknown): AdminCatalog {
  if (
    !isRecord(value) ||
    typeof value.login !== 'string' ||
    !isRecord(value.texts) ||
    !Object.values(value.texts).every(isAdminText) ||
    !Array.isArray(value.galleries) ||
    !value.galleries.every(isAdminGallery)
  ) {
    throw new Error('Katalog administrace má neplatný formát.');
  }
  return {
    login: value.login,
    testing: value.testing === true,
    heroPhotoId: typeof value.heroPhotoId === 'string' ? value.heroPhotoId : null,
    texts: value.texts as Record<string, AdminText>,
    galleries: value.galleries,
  };
}

export function parseAdminGallery(value: unknown): AdminGallery {
  if (!isRecord(value) || !isAdminGallery(value.gallery)) {
    throw new Error('Galerie má neplatný formát.');
  }
  return value.gallery;
}
