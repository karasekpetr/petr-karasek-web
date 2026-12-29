import { describe, expect, test } from 'vitest';

import {
  createFolderKey,
  validateGalleryDocument,
  validateGalleryOrder,
  validatePhotoIds,
  validateTitle,
  validateUploadedPhotos,
} from '../functions/_lib/gallery-domain';

const document = {
  title: ' Hory ',
  introduction: '',
  status: 'published',
  coverPhotoId: 'b',
  photos: [
    { id: 'a', alt: '', caption: ' Ráno ' },
    { id: 'b', alt: 'Štít', caption: '' },
  ],
};
const file = { sha: 'a'.repeat(40), width: 10, height: 5, mimeType: 'image/webp' };

describe('klíč galerie', () => {
  test.each([
    ['Toulky krajinou', 'toulky-krajinou'],
    ['  Žluťoučký kůň — 2026!  ', 'zlutoucky-kun-2026'],
    ['日本', 'galerie'],
    ['Order', 'order-2'],
    ['Devel', 'devel-2'],
    ['Hory', 'hory-3'],
  ])('z názvu „%s“ vznikne %s', (title, key) => {
    expect(createFolderKey(title, new Set(['hory', 'hory-2']))).toBe(key);
  });
});

describe('validace požadavků', () => {
  test('přijme publikovanou galerii i bez úvodu a popisků a ořízne mezery', () => {
    expect(validateGalleryDocument(document)).toEqual({
      ...document,
      title: 'Hory',
      photos: [{ id: 'a', alt: '', caption: 'Ráno' }, document.photos[1]],
    });
  });

  test.each([
    ['bez názvu', { title: ' ' }, 'název'],
    ['s neznámým stavem', { status: 'hidden' }, 'stav'],
    ['s cizím náhledem', { coverPhotoId: 'c' }, 'Náhled'],
    [
      'publikovanou bez fotografií',
      { photos: [], coverPhotoId: null },
      'alespoň jednu',
    ],
    [
      's opakovanou fotografií',
      { photos: [document.photos[0], document.photos[0]], coverPhotoId: null },
      'jen jednou',
    ],
    ['s příliš dlouhým úvodem', { introduction: 'x'.repeat(2001) }, 'nejvýš 2000'],
  ])('odmítne galerii %s', (_name, change, message) => {
    expect(() => validateGalleryDocument({ ...document, ...change })).toThrow(message);
  });

  test('koncept smí být prázdný', () => {
    expect(
      validateGalleryDocument({
        ...document,
        status: 'draft',
        photos: [],
        coverPhotoId: null,
      }).photos,
    ).toEqual([]);
  });

  test('odmítne neplatná data ostatních požadavků', () => {
    expect(() => validateTitle({ title: '' })).toThrow('Zadejte název');
    expect(() => validateGalleryOrder({ folderKeys: ['a', 'a'] })).toThrow('Pořadí');
    expect(() => validatePhotoIds({ ids: [] })).toThrow('Vyberte');
    expect(() => validateUploadedPhotos({ photos: [] })).toThrow('žádné');
    expect(() =>
      validateUploadedPhotos({
        photos: [{ name: 'a', full: { ...file, sha: '../../x' }, thumb: file }],
      }),
    ).toThrow('neplatný formát');
    expect(() =>
      validateUploadedPhotos({
        photos: Array.from({ length: 41 }, () => ({
          name: 'a',
          full: file,
          thumb: file,
        })),
      }),
    ).toThrow('nejvýš 40');
  });
});
