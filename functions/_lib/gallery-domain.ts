export type GalleryStatus = 'draft' | 'published' | 'archived';

export interface GalleryAsset {
  filename: string;
  url: string;
  width: number;
  height: number;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}

export interface GalleryAssetFolder {
  folder: string;
  photos: readonly GalleryAsset[];
}

export interface GalleryPhotoDocument {
  filename: string;
  alt: string;
  caption: string | null;
  order: number;
}

export interface GalleryDocument {
  title: string;
  introduction: string;
  coverFilename: string | null;
  order: number;
  status: GalleryStatus;
  purgeStaleMetadata: boolean;
  photos: GalleryPhotoDocument[];
}

export class GalleryValidationError extends Error {
  readonly status = 400;
}

function fail(message: string): never {
  throw new GalleryValidationError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(
  record: Record<string, unknown>,
  keys: readonly string[],
): boolean {
  const actual = Object.keys(record).sort();
  const expected = [...keys].sort();
  return (
    actual.length === expected.length &&
    actual.every((key, index) => key === expected[index])
  );
}

function isNonNegativeInteger(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0;
}

export function validateGalleryDocument(
  manifest: readonly GalleryAssetFolder[],
  folderKey: string,
  body: unknown,
): GalleryDocument {
  const folder = manifest.find((candidate) => candidate.folder === folderKey);
  if (!folder) fail('Neznámá složka galerie.');

  if (
    !isRecord(body) ||
    !hasExactKeys(body, [
      'title',
      'introduction',
      'coverFilename',
      'order',
      'status',
      'purgeStaleMetadata',
      'photos',
    ]) ||
    typeof body.title !== 'string' ||
    typeof body.introduction !== 'string' ||
    (body.coverFilename !== null && typeof body.coverFilename !== 'string') ||
    typeof body.purgeStaleMetadata !== 'boolean' ||
    !Array.isArray(body.photos)
  ) {
    fail('Dokument galerie má neplatný formát.');
  }

  if (!isNonNegativeInteger(body.order)) {
    fail('Pořadí galerie musí být nezáporné celé číslo.');
  }

  if (
    body.status !== 'draft' &&
    body.status !== 'published' &&
    body.status !== 'archived'
  ) {
    fail('Neplatný stav galerie.');
  }

  const photos: GalleryPhotoDocument[] = body.photos.map((value) => {
    if (
      !isRecord(value) ||
      !hasExactKeys(value, ['filename', 'alt', 'caption', 'order']) ||
      typeof value.filename !== 'string' ||
      typeof value.alt !== 'string' ||
      (value.caption !== null && typeof value.caption !== 'string')
    ) {
      fail('Fotografie má neplatný formát.');
    }
    if (!isNonNegativeInteger(value.order)) {
      fail('Pořadí fotografie musí být nezáporné celé číslo.');
    }
    return {
      filename: value.filename,
      alt: value.alt,
      caption: value.caption,
      order: value.order,
    };
  });

  const filenames = photos.map((photo) => photo.filename);
  if (new Set(filenames).size !== filenames.length) {
    fail('Každá fotografie smí být uvedena pouze jednou.');
  }
  const expectedFilenames = new Set(folder.photos.map((photo) => photo.filename));
  if (
    filenames.length !== expectedFilenames.size ||
    filenames.some((filename) => !expectedFilenames.has(filename))
  ) {
    fail('Seznam fotografií neodpovídá souborům ve složce.');
  }
  const photoOrders = photos.map((photo) => photo.order);
  if (new Set(photoOrders).size !== photoOrders.length) {
    fail('Pořadí fotografií musí být jedinečné.');
  }

  if (body.coverFilename !== null && !expectedFilenames.has(body.coverFilename)) {
    fail('Náhled galerie musí být souborem z její složky.');
  }

  if (body.status === 'published') {
    if (!body.title.trim()) fail('Publikovaná galerie musí mít název.');
    if (!body.introduction.trim()) fail('Publikovaná galerie musí mít úvod.');
    if (photos.length === 0) {
      fail('Publikovaná galerie musí obsahovat alespoň jednu fotografii.');
    }
    if (body.coverFilename === null) {
      fail('Publikovaná galerie musí mít platný náhled.');
    }
    if (photos.some((photo) => !photo.alt.trim())) {
      fail('Každá publikovaná fotografie musí mít alternativní text.');
    }
  }

  return {
    title: body.title,
    introduction: body.introduction,
    coverFilename: body.coverFilename,
    order: body.order,
    status: body.status,
    purgeStaleMetadata: body.purgeStaleMetadata,
    photos,
  };
}

export function validateGalleryOrder(
  manifest: readonly GalleryAssetFolder[],
  body: unknown,
): string[] {
  if (
    !isRecord(body) ||
    !hasExactKeys(body, ['folderKeys']) ||
    !Array.isArray(body.folderKeys) ||
    body.folderKeys.some((folderKey) => typeof folderKey !== 'string')
  ) {
    fail('Pořadí galerií má neplatný formát.');
  }

  const folderKeys = body.folderKeys as string[];
  if (new Set(folderKeys).size !== folderKeys.length) {
    fail('Každá složka galerie smí být v pořadí pouze jednou.');
  }
  const detected = new Set(manifest.map((folder) => folder.folder));
  if (folderKeys.some((folderKey) => !detected.has(folderKey))) {
    fail('Pořadí obsahuje neznámou složku galerie.');
  }
  if (folderKeys.length !== detected.size) {
    fail('Pořadí musí obsahovat všechny složky galerií.');
  }

  return [...folderKeys];
}
