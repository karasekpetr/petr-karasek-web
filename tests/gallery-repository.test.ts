import { describe, expect, test } from 'vitest';

import type { D1Database, D1PreparedStatement, D1Result } from '../functions/_lib/d1';
import { GalleryRepository } from '../functions/_lib/gallery-repository';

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
  {
    folder: 'beta',
    photos: [
      {
        filename: 'c.png',
        url: '/galleries/beta/c.png',
        width: 40,
        height: 30,
        mimeType: 'image/png' as const,
      },
    ],
  },
  { folder: 'empty', photos: [] },
] as const;

const galleryRows: Array<{
  folder_key: string;
  title: string;
  introduction: string;
  cover_filename: string | null;
  sort_order: number;
  status: string;
  metadata_configured: number;
}> = [
  {
    folder_key: 'alpha',
    title: 'Alfa',
    introduction: 'První galerie',
    cover_filename: 'missing.jpg',
    sort_order: 1,
    status: 'published',
    metadata_configured: 1,
  },
  {
    folder_key: 'beta',
    title: 'Beta',
    introduction: '',
    cover_filename: 'c.png',
    sort_order: 0,
    status: 'draft',
    metadata_configured: 1,
  },
  {
    folder_key: 'gone',
    title: 'Stará galerie',
    introduction: '',
    cover_filename: 'ghost.jpg',
    sort_order: 2,
    status: 'archived',
    metadata_configured: 1,
  },
];

const photoRows = [
  {
    folder_key: 'alpha',
    filename: 'a.jpg',
    alt_text: 'Áčko',
    caption: null,
    sort_order: 2,
  },
  {
    folder_key: 'alpha',
    filename: 'b.webp',
    alt_text: 'Béčko',
    caption: 'Druhý snímek',
    sort_order: 0,
  },
  {
    folder_key: 'alpha',
    filename: 'missing.jpg',
    alt_text: 'Chybějící',
    caption: null,
    sort_order: 1,
  },
  {
    folder_key: 'beta',
    filename: 'c.png',
    alt_text: '',
    caption: null,
    sort_order: 0,
  },
  {
    folder_key: 'gone',
    filename: 'ghost.jpg',
    alt_text: 'Pryč',
    caption: null,
    sort_order: 0,
  },
];

class FakeStatement implements D1PreparedStatement {
  readonly bound: unknown[] = [];

  constructor(
    readonly query: string,
    private readonly database: FakeDatabase,
  ) {}

  bind(...values: unknown[]): D1PreparedStatement {
    this.bound.push(...values);
    return this;
  }

  async first<T>(): Promise<T | null> {
    const result = await this.all<T>();
    return result.results[0] ?? null;
  }

  async all<T>(): Promise<D1Result<T>> {
    const rows = this.query.includes('FROM photo_metadata')
      ? this.database.photoData
      : this.database.galleryData;
    const filtered = this.query.includes('WHERE status = ?')
      ? rows.filter((row) => 'status' in row && row.status === this.bound[0])
      : rows;
    return { success: true, results: filtered as T[] };
  }

  async run(): Promise<D1Result> {
    this.database.individualRuns += 1;
    return { success: true, results: [] };
  }
}

class FakeDatabase implements D1Database {
  readonly prepared: FakeStatement[] = [];
  readonly batches: D1PreparedStatement[][] = [];
  individualRuns = 0;

  constructor(
    readonly galleryData = galleryRows,
    readonly photoData = photoRows,
  ) {}

  prepare(query: string): D1PreparedStatement {
    const statement = new FakeStatement(query, this);
    this.prepared.push(statement);
    return statement;
  }

  async batch(statements: D1PreparedStatement[]): Promise<D1Result[]> {
    this.batches.push(statements);
    return statements.map(() => ({ success: true, results: [] }));
  }
}

class StatefulOrderingDatabase extends FakeDatabase {
  readonly galleryOrders = new Map([
    ['alpha', 8],
    ['beta', 9],
  ]);

  override async batch(statements: D1PreparedStatement[]): Promise<D1Result[]> {
    await super.batch(statements);
    for (const statement of statements as FakeStatement[]) {
      if (statement.query.includes('INSERT INTO galleries')) {
        this.galleryOrders.set(
          statement.bound[0] as string,
          statement.bound[1] as number,
        );
      } else if (statement.query.includes('UPDATE galleries SET sort_order')) {
        const folderKey = statement.bound[1] as string;
        if (this.galleryOrders.has(folderKey)) {
          this.galleryOrders.set(folderKey, statement.bound[0] as number);
        }
      }
    }
    return statements.map(() => ({ success: true, results: [] }));
  }
}

describe('GalleryRepository reads', () => {
  test('returns only published configured galleries with valid covers and ordered manifest-backed photos', async () => {
    const database = new FakeDatabase(
      galleryRows.map((gallery) =>
        gallery.folder_key === 'alpha'
          ? { ...gallery, cover_filename: 'a.jpg' }
          : gallery,
      ),
    );
    const repository = new GalleryRepository(database, manifest);

    await expect(repository.getPublicGalleries()).resolves.toEqual([
      {
        folderKey: 'alpha',
        title: 'Alfa',
        introduction: 'První galerie',
        cover: {
          id: 'a.jpg',
          filename: 'a.jpg',
          url: '/galleries/alpha/a.jpg',
          width: 100,
          height: 80,
          mimeType: 'image/jpeg',
          alt: 'Áčko',
        },
        photos: [
          {
            id: 'b.webp',
            filename: 'b.webp',
            url: '/galleries/alpha/b.webp',
            width: 120,
            height: 90,
            mimeType: 'image/webp',
            alt: 'Béčko',
            caption: 'Druhý snímek',
          },
          {
            id: 'a.jpg',
            filename: 'a.jpg',
            url: '/galleries/alpha/a.jpg',
            width: 100,
            height: 80,
            mimeType: 'image/jpeg',
            alt: 'Áčko',
          },
        ],
      },
    ]);
    expect(
      database.prepared.every(
        (statement) =>
          statement.query.includes('?') || !statement.query.includes('WHERE'),
      ),
    ).toBe(true);
  });

  test('filters a published gallery whose configured cover file is missing', async () => {
    const repository = new GalleryRepository(new FakeDatabase(), manifest);

    await expect(repository.getPublicGalleries()).resolves.toEqual([]);
    await expect(repository.getPublicGallery('alpha')).resolves.toBeNull();
  });

  test('returns no public detail for unknown, draft, archived, or missing static folders', async () => {
    const archivedManifest = [
      ...manifest,
      {
        folder: 'archived',
        photos: [
          {
            filename: 'archive.jpg',
            url: '/galleries/archived/archive.jpg',
            width: 50,
            height: 40,
            mimeType: 'image/jpeg' as const,
          },
        ],
      },
    ];
    const repository = new GalleryRepository(
      new FakeDatabase(
        [
          ...galleryRows,
          {
            folder_key: 'archived',
            title: 'Archiv',
            introduction: 'Starší práce',
            cover_filename: 'archive.jpg',
            sort_order: 3,
            status: 'archived',
            metadata_configured: 1,
          },
        ],
        [
          ...photoRows,
          {
            folder_key: 'archived',
            filename: 'archive.jpg',
            alt_text: 'Archivní fotografie',
            caption: null,
            sort_order: 0,
          },
        ],
      ),
      archivedManifest,
    );

    await expect(repository.getPublicGallery('beta')).resolves.toBeNull();
    await expect(repository.getPublicGallery('archived')).resolves.toBeNull();
    await expect(repository.getPublicGallery('gone')).resolves.toBeNull();
    await expect(repository.getPublicGallery('unknown')).resolves.toBeNull();
  });

  test('admin catalog keeps detected folders and stale metadata with explicit warnings', async () => {
    const repository = new GalleryRepository(new FakeDatabase(), manifest);

    const catalog = await repository.getAdminCatalog();

    expect(catalog.map((gallery) => gallery.folderKey)).toEqual([
      'beta',
      'alpha',
      'gone',
      'empty',
    ]);
    expect(catalog.find((gallery) => gallery.folderKey === 'alpha')?.warnings).toEqual([
      'Soubor „missing.jpg“ chybí ve složce galerie „alpha“.',
      'Náhledový soubor „missing.jpg“ není ve složce galerie „alpha“.',
    ]);
    expect(catalog.find((gallery) => gallery.folderKey === 'gone')?.warnings).toEqual([
      'Složka galerie „gone“ chybí ve statických souborech.',
      'Soubor „ghost.jpg“ chybí ve složce galerie „gone“.',
      'Náhledový soubor „ghost.jpg“ není ve složce galerie „gone“.',
    ]);
    expect(catalog.find((gallery) => gallery.folderKey === 'empty')?.warnings).toEqual([
      'Složka galerie „empty“ nemá nastavená metadata.',
    ]);
    expect(
      catalog.find((gallery) => gallery.folderKey === 'gone')?.photos[0],
    ).toMatchObject({ filename: 'ghost.jpg', missing: true, alt: 'Pryč' });
  });

  test('keeps a blank order placeholder visibly unconfigured', async () => {
    const database = new FakeDatabase([
      ...galleryRows,
      {
        folder_key: 'empty',
        title: '',
        introduction: '',
        cover_filename: null,
        sort_order: 3,
        status: 'draft',
        metadata_configured: 0,
      },
    ]);
    const repository = new GalleryRepository(database, manifest);

    const gallery = (await repository.getAdminCatalog()).find(
      (candidate) => candidate.folderKey === 'empty',
    );

    expect(gallery).toMatchObject({ configured: false });
    expect(gallery?.warnings).toContain(
      'Složka galerie „empty“ nemá nastavená metadata.',
    );
  });
});

describe('GalleryRepository writes', () => {
  test('updates a complete gallery through prepared statements in one atomic batch', async () => {
    const database = new FakeDatabase();
    const repository = new GalleryRepository(database, manifest);
    const body = {
      title: 'Alfa',
      introduction: 'Nový úvod',
      coverFilename: 'a.jpg',
      order: 3,
      status: 'published',
      purgeStaleMetadata: false,
      photos: [
        { filename: 'a.jpg', alt: 'A', caption: null, order: 1 },
        { filename: 'b.webp', alt: 'B', caption: 'Popisek', order: 0 },
      ],
    };

    await repository.updateGallery('alpha', body);

    expect(database.batches).toHaveLength(1);
    expect(database.batches[0]).toHaveLength(3);
    expect(database.individualRuns).toBe(0);
    expect(database.prepared.map((statement) => statement.bound)).toEqual([
      ['alpha', 'Alfa', 'Nový úvod', 'a.jpg', 3, 'published'],
      ['alpha', 'a.jpg', 'A', null, 1],
      ['alpha', 'b.webp', 'B', 'Popisek', 0],
    ]);
    expect(database.prepared[0].query).toContain('ON CONFLICT(folder_key) DO UPDATE');
    expect(
      database.prepared.some((statement) =>
        statement.query.includes('DELETE FROM photo_metadata'),
      ),
    ).toBe(false);
    expect(
      database.prepared
        .slice(1)
        .every((statement) =>
          statement.query.includes('ON CONFLICT(folder_key, filename) DO UPDATE'),
        ),
    ).toBe(true);
  });

  test('purges stale photo rows only after explicit confirmation', async () => {
    const database = new FakeDatabase();
    const repository = new GalleryRepository(database, manifest);

    await repository.updateGallery('alpha', {
      title: 'Alfa',
      introduction: 'Nový úvod',
      coverFilename: 'a.jpg',
      order: 3,
      status: 'published',
      purgeStaleMetadata: true,
      photos: [
        { filename: 'a.jpg', alt: 'A', caption: null, order: 1 },
        { filename: 'b.webp', alt: 'B', caption: 'Popisek', order: 0 },
      ],
    });

    expect(database.batches[0]).toHaveLength(4);
    expect(database.prepared[1].query).toContain('DELETE FROM photo_metadata');
    expect(database.prepared[1].bound).toEqual(['alpha']);
  });

  test('updates every detected gallery order through one prepared batch', async () => {
    const database = new FakeDatabase();
    const repository = new GalleryRepository(database, manifest);

    await repository.updateGalleryOrder({ folderKeys: ['empty', 'beta', 'alpha'] });

    expect(database.batches).toHaveLength(1);
    expect(database.batches[0]).toHaveLength(3);
    expect(database.prepared.map((statement) => statement.bound)).toEqual([
      ['empty', 0],
      ['beta', 1],
      ['alpha', 2],
    ]);
    expect(database.prepared.every((statement) => statement.query.includes('?'))).toBe(
      true,
    );
  });

  test('persists ordering for a newly detected folder without configured metadata', async () => {
    const database = new StatefulOrderingDatabase();
    const repository = new GalleryRepository(database, manifest);

    await repository.updateGalleryOrder({ folderKeys: ['empty', 'beta', 'alpha'] });

    expect(Object.fromEntries(database.galleryOrders)).toEqual({
      empty: 0,
      beta: 1,
      alpha: 2,
    });
    expect(
      database.prepared.every((statement) =>
        statement.query.includes('ON CONFLICT(folder_key) DO UPDATE'),
      ),
    ).toBe(true);
  });
});
