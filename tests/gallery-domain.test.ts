import { describe, expect, test } from 'vitest';

import {
  GalleryValidationError,
  validateGalleryDocument,
  validateGalleryOrder,
} from '../functions/_lib/gallery-domain';

const manifest = [
  {
    folder: 'alpha',
    photos: [
      {
        filename: 'a.jpg',
        url: '/galleries/alpha/a.jpg',
        width: 100,
        height: 80,
        mimeType: 'image/jpeg' as const,
      },
      {
        filename: 'b.webp',
        url: '/galleries/alpha/b.webp',
        width: 120,
        height: 90,
        mimeType: 'image/webp' as const,
      },
    ],
  },
  { folder: 'empty', photos: [] },
] as const;

function completeDocument() {
  return {
    title: 'Galerie',
    introduction: 'Úvod galerie',
    coverFilename: 'a.jpg',
    order: 0,
    status: 'published',
    purgeStaleMetadata: false,
    photos: [
      { filename: 'a.jpg', alt: 'První fotografie', caption: null, order: 0 },
      { filename: 'b.webp', alt: 'Druhá fotografie', caption: 'Popisek', order: 1 },
    ],
  };
}

describe('gallery document validation', () => {
  test('accepts a complete published document for the exact generated photo set', () => {
    expect(validateGalleryDocument(manifest, 'alpha', completeDocument())).toEqual(
      completeDocument(),
    );
  });

  test.each([
    ['unknown folder', 'missing', completeDocument(), 'Neznámá složka galerie.'],
    [
      'missing stale purge choice',
      'alpha',
      (() => {
        const document: Partial<ReturnType<typeof completeDocument>> =
          completeDocument();
        delete document.purgeStaleMetadata;
        return document;
      })(),
      'Dokument galerie má neplatný formát.',
    ],
    [
      'unknown filename',
      'alpha',
      {
        ...completeDocument(),
        photos: [
          completeDocument().photos[0],
          { filename: 'c.jpg', alt: 'Cizí fotografie', caption: null, order: 1 },
        ],
      },
      'Seznam fotografií neodpovídá souborům ve složce.',
    ],
    [
      'omitted manifest file',
      'alpha',
      { ...completeDocument(), photos: [completeDocument().photos[0]] },
      'Seznam fotografií neodpovídá souborům ve složce.',
    ],
    [
      'duplicate filename',
      'alpha',
      {
        ...completeDocument(),
        photos: [completeDocument().photos[0], completeDocument().photos[0]],
      },
      'Každá fotografie smí být uvedena pouze jednou.',
    ],
    [
      'duplicate photo order',
      'alpha',
      {
        ...completeDocument(),
        photos: completeDocument().photos.map((photo) => ({ ...photo, order: 0 })),
      },
      'Pořadí fotografií musí být jedinečné.',
    ],
    [
      'negative gallery order',
      'alpha',
      { ...completeDocument(), order: -1 },
      'Pořadí galerie musí být nezáporné celé číslo.',
    ],
    [
      'fractional photo order',
      'alpha',
      {
        ...completeDocument(),
        photos: [
          { ...completeDocument().photos[0], order: 0.5 },
          completeDocument().photos[1],
        ],
      },
      'Pořadí fotografie musí být nezáporné celé číslo.',
    ],
    [
      'invalid status',
      'alpha',
      { ...completeDocument(), status: 'hidden' },
      'Neplatný stav galerie.',
    ],
  ])('rejects $0', (_name, folderKey, body, message) => {
    expect(() => validateGalleryDocument(manifest, folderKey, body)).toThrow(message);
  });

  test.each([
    [{ ...completeDocument(), title: '   ' }, 'Publikovaná galerie musí mít název.'],
    [
      { ...completeDocument(), introduction: '  ' },
      'Publikovaná galerie musí mít úvod.',
    ],
    [
      { ...completeDocument(), coverFilename: null },
      'Publikovaná galerie musí mít platný náhled.',
    ],
    [
      {
        ...completeDocument(),
        photos: [
          { ...completeDocument().photos[0], alt: ' ' },
          completeDocument().photos[1],
        ],
      },
      'Každá publikovaná fotografie musí mít alternativní text.',
    ],
  ])('enforces publication requirements', (body, message) => {
    expect(() => validateGalleryDocument(manifest, 'alpha', body)).toThrow(message);
  });

  test('allows empty text and no cover for a draft with the exact detected photo set', () => {
    const draft = {
      ...completeDocument(),
      title: '',
      introduction: '',
      coverFilename: null,
      status: 'draft',
      photos: completeDocument().photos.map((photo) => ({ ...photo, alt: '' })),
    };

    expect(validateGalleryDocument(manifest, 'alpha', draft)).toEqual(draft);
  });

  test('rejects publication of an empty folder', () => {
    expect(() =>
      validateGalleryDocument(manifest, 'empty', {
        title: 'Prázdná',
        introduction: 'Bez fotografií',
        coverFilename: null,
        order: 1,
        status: 'published',
        purgeStaleMetadata: false,
        photos: [],
      }),
    ).toThrow('Publikovaná galerie musí obsahovat alespoň jednu fotografii.');
  });

  test('uses a typed client-safe validation error', () => {
    try {
      validateGalleryDocument(manifest, 'missing', completeDocument());
      throw new Error('expected validation to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(GalleryValidationError);
      expect(error).toMatchObject({ status: 400 });
    }
  });
});

describe('gallery ordering validation', () => {
  test('accepts each detected folder exactly once', () => {
    expect(validateGalleryOrder(manifest, { folderKeys: ['empty', 'alpha'] })).toEqual([
      'empty',
      'alpha',
    ]);
  });

  test.each([
    [{ folderKeys: ['alpha'] }, 'Pořadí musí obsahovat všechny složky galerií.'],
    [
      { folderKeys: ['alpha', 'alpha'] },
      'Každá složka galerie smí být v pořadí pouze jednou.',
    ],
    [{ folderKeys: ['alpha', 'other'] }, 'Pořadí obsahuje neznámou složku galerie.'],
  ])('rejects an inexact detected-folder set', (body, message) => {
    expect(() => validateGalleryOrder(manifest, body)).toThrow(message);
  });
});
