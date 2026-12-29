import { ApiError } from './errors';
import type { ImageMimeType } from './image-info';
import { isSiteTextKey, type SiteTexts, textRule } from './site-texts';

export type GalleryStatus = 'draft' | 'published' | 'archived';

export interface PhotoTexts {
  id: string;
  alt: string;
  caption: string;
}

/** Úplný stav galerie z formuláře. Pořadí fotografií určuje pořadí v poli. */
export interface GalleryDocument {
  title: string;
  introduction: string;
  status: GalleryStatus;
  coverPhotoId: string | null;
  photos: PhotoTexts[];
}

export interface UploadedFile {
  sha: string;
  width: number;
  height: number;
  mimeType: ImageMimeType;
}

export interface UploadedPhoto {
  name: string;
  full: UploadedFile;
  thumb: UploadedFile;
}

export const MAX_TITLE = 120;
export const MAX_INTRODUCTION = 2000;
export const MAX_ALT = 300;
export const MAX_CAPTION = 500;
export const MAX_PHOTOS_PER_COMMIT = 40;

/** Kolidují s pevnými adresami API. */
/** order je adresa API, devel a local jsou složky testovacích prostředí v úložišti. */
const RESERVED_KEYS = new Set(['order', 'devel', 'local']);

function fail(message: string): never {
  throw new ApiError(400, message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, label: string, maximum: number): string {
  if (typeof value !== 'string') fail(`${label} má neplatný formát.`);
  const trimmed = value.trim();
  if (trimmed.length > maximum) {
    fail(`${label} smí mít nejvýš ${maximum} znaků.`);
  }
  return trimmed;
}

function stringList(value: unknown, message: string): string[] {
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== 'string') ||
    new Set(value).size !== value.length
  ) {
    fail(message);
  }
  return value as string[];
}

export function validateTitle(body: unknown): string {
  if (!isRecord(body)) fail('Požadavek má neplatný formát.');
  const title = text(body.title, 'Název galerie', MAX_TITLE);
  if (!title) fail('Zadejte název galerie.');
  return title;
}

export function validateGalleryDocument(body: unknown): GalleryDocument {
  if (!isRecord(body) || !Array.isArray(body.photos)) {
    fail('Dokument galerie má neplatný formát.');
  }
  const { status, coverPhotoId } = body;
  if (status !== 'draft' && status !== 'published' && status !== 'archived') {
    fail('Neplatný stav galerie.');
  }
  const photos = body.photos.map((photo): PhotoTexts => {
    if (!isRecord(photo) || typeof photo.id !== 'string') {
      fail('Fotografie má neplatný formát.');
    }
    return {
      id: photo.id,
      alt: text(photo.alt, 'Alternativní text', MAX_ALT),
      caption: text(photo.caption, 'Popisek', MAX_CAPTION),
    };
  });
  const ids = new Set(photos.map((photo) => photo.id));
  if (ids.size !== photos.length) fail('Každá fotografie smí být uvedena jen jednou.');
  if (
    coverPhotoId !== null &&
    (typeof coverPhotoId !== 'string' || !ids.has(coverPhotoId))
  ) {
    fail('Náhled galerie musí být jedna z jejích fotografií.');
  }
  const title = text(body.title, 'Název galerie', MAX_TITLE);
  if (!title) fail('Galerie musí mít název.');
  if (status === 'published' && photos.length === 0) {
    fail('Publikovaná galerie musí obsahovat alespoň jednu fotografii.');
  }
  return {
    title,
    introduction: text(body.introduction, 'Úvod galerie', MAX_INTRODUCTION),
    status,
    coverPhotoId,
    photos,
  };
}

export function validateGalleryOrder(body: unknown): string[] {
  const message = 'Pořadí galerií má neplatný formát.';
  if (!isRecord(body)) fail(message);
  return stringList(body.folderKeys, message);
}

export function validatePhotoIds(body: unknown): string[] {
  const message = 'Výběr fotografií má neplatný formát.';
  if (!isRecord(body)) fail(message);
  const ids = stringList(body.ids, message);
  if (ids.length === 0) fail('Vyberte alespoň jednu fotografii.');
  return ids;
}

export function validateHeroPhoto(body: unknown): string | null {
  if (!isRecord(body) || (body.photoId !== null && typeof body.photoId !== 'string')) {
    fail('Výběr fotografie do záhlaví má neplatný formát.');
  }
  return body.photoId;
}

/** Přijme jen změněné texty. Prázdný znamená návrat k původnímu znění. */
export function validateSiteTexts(body: unknown): SiteTexts {
  if (!isRecord(body) || !isRecord(body.texts)) {
    fail('Texty stránek mají neplatný formát.');
  }
  const texts: SiteTexts = {};
  for (const [key, value] of Object.entries(body.texts)) {
    if (!isSiteTextKey(key)) fail('Tento text na webu není. Obnovte stránku.');
    const { max, paragraphs } = textRule(key);
    const clean =
      typeof value !== 'string'
        ? value
        : paragraphs
          ? value.replace(/\r\n?/g, '\n')
          : value.replace(/\s+/g, ' ');
    texts[key] = text(clean, 'Text', max);
  }
  return texts;
}

function isDimension(value: unknown): value is number {
  return (
    Number.isInteger(value) && (value as number) > 0 && (value as number) <= 20_000
  );
}

function uploadedFile(value: unknown): UploadedFile {
  if (
    !isRecord(value) ||
    typeof value.sha !== 'string' ||
    !/^[0-9a-f]{40,64}$/.test(value.sha) ||
    !isDimension(value.width) ||
    !isDimension(value.height) ||
    (value.mimeType !== 'image/webp' && value.mimeType !== 'image/jpeg')
  ) {
    fail('Nahraná fotografie má neplatný formát.');
  }
  return {
    sha: value.sha,
    width: value.width,
    height: value.height,
    mimeType: value.mimeType,
  };
}

export function validateUploadedPhotos(body: unknown): UploadedPhoto[] {
  if (!isRecord(body) || !Array.isArray(body.photos) || body.photos.length === 0) {
    fail('Nebyly nahrány žádné fotografie.');
  }
  if (body.photos.length > MAX_PHOTOS_PER_COMMIT) {
    fail(`Najednou lze přidat nejvýš ${MAX_PHOTOS_PER_COMMIT} fotografií.`);
  }
  return body.photos.map((photo) => {
    if (!isRecord(photo) || typeof photo.name !== 'string') {
      fail('Nahraná fotografie má neplatný formát.');
    }
    return {
      name: photo.name.slice(0, 200),
      full: uploadedFile(photo.full),
      thumb: uploadedFile(photo.thumb),
    };
  });
}

/** Z názvu vytvoří klíč do adresy; klíč se později nemění ani po přejmenování. */
export function createFolderKey(title: string, existing: ReadonlySet<string>): string {
  const base =
    title
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 60)
      .replace(/^-+|-+$/g, '') || 'galerie';
  let key = base;
  for (let suffix = 2; existing.has(key) || RESERVED_KEYS.has(key); suffix += 1) {
    key = `${base}-${suffix}`;
  }
  return key;
}
