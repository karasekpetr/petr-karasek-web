import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, test } from 'vitest';

import { galleryManifest } from '../src/generated/gallery-manifest';

const databases: DatabaseSync[] = [];

afterEach(() => {
  for (const database of databases.splice(0)) database.close();
});

async function initialDatabase() {
  const database = new DatabaseSync(':memory:');
  databases.push(database);
  database.exec('PRAGMA foreign_keys = ON');
  database.exec(
    await readFile(resolve('migrations/0001_gallery_metadata.sql'), 'utf8'),
  );
  return database;
}

async function migratedDatabase() {
  const database = await initialDatabase();
  database.exec(
    await readFile(resolve('migrations/0002_gallery_configured.sql'), 'utf8'),
  );
  return database;
}

describe('initial D1 gallery migration', () => {
  test('creates normalized constrained gallery and photo metadata tables', async () => {
    const database = await migratedDatabase();

    expect(() =>
      database
        .prepare(
          `INSERT INTO galleries
            (folder_key, title, introduction, cover_filename, sort_order, status)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run('invalid', '', '', null, 0, 'hidden'),
    ).toThrow(/CHECK constraint failed/);
    expect(() =>
      database
        .prepare(
          `INSERT INTO photo_metadata
            (folder_key, filename, alt_text, caption, sort_order)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run('missing-gallery', 'x.jpg', '', null, 0),
    ).toThrow(/FOREIGN KEY constraint failed/);
  });

  test('seeds exactly the approved galleries and non-overlapping files', async () => {
    const database = await migratedDatabase();

    expect(
      database
        .prepare(
          `SELECT folder_key, title, introduction, cover_filename, sort_order, status
           FROM galleries ORDER BY sort_order`,
        )
        .all(),
    ).toEqual([
      {
        folder_key: 'toulky-krajinou',
        title: 'Toulky krajinou',
        introduction:
          'Cesty, na kterých není kam spěchat. Série o krajině, proměnlivém světle a chvílích, kdy stačí zastavit a dívat se.',
        cover_filename: 'img1.jpeg',
        sort_order: 0,
        status: 'published',
      },
      {
        folder_key: 'ticha-setkani',
        title: 'Tichá setkání',
        introduction:
          'Portréty tvorů i drobných okamžiků, které se objeví bez varování. Blízkost, klid a pozornost věnovaná jednomu pohledu.',
        cover_filename: 'img2.webp',
        sort_order: 1,
        status: 'published',
      },
    ]);

    expect(
      database
        .prepare(
          `SELECT folder_key, filename, alt_text, caption, sort_order
           FROM photo_metadata ORDER BY folder_key, sort_order`,
        )
        .all(),
    ).toEqual([
      {
        folder_key: 'ticha-setkani',
        filename: 'img2.webp',
        alt_text: 'Detail pelikána v měkkém světle',
        caption: 'Krátké setkání z bezprostřední blízkosti.',
        sort_order: 0,
      },
      {
        folder_key: 'ticha-setkani',
        filename: 'img4.jpg',
        alt_text: 'Bílý leknín na tmavé vodní hladině',
        caption: 'Ticho na hladině.',
        sort_order: 1,
      },
      {
        folder_key: 'toulky-krajinou',
        filename: 'img1.jpeg',
        alt_text: 'Lesní cesta vedoucí k horskému jezeru',
        caption: 'Cesta k hladině mezi stromy.',
        sort_order: 0,
      },
      {
        folder_key: 'toulky-krajinou',
        filename: 'img5.jpg',
        alt_text: 'Horské jezero pod dramatickou večerní oblohou',
        caption: 'Modrá hodina pod horami.',
        sort_order: 1,
      },
      {
        folder_key: 'toulky-krajinou',
        filename: 'img3.jpeg',
        alt_text: 'Luční květy osvětlené zapadajícím sluncem',
        caption: 'Poslední světlo v trávě.',
        sort_order: 2,
      },
    ]);

    const duplicateFilenames = database
      .prepare(
        `SELECT filename FROM photo_metadata
         GROUP BY filename HAVING COUNT(DISTINCT folder_key) > 1`,
      )
      .all();
    expect(duplicateFilenames).toEqual([]);
  });

  test('seeded D1 identities exactly match the generated manifest', async () => {
    const database = await migratedDatabase();
    const databaseIdentities = database
      .prepare(
        `SELECT folder_key, filename FROM photo_metadata
         ORDER BY folder_key, filename`,
      )
      .all()
      .map((row) => `${String(row.folder_key)}/${String(row.filename)}`);
    const manifestIdentities = galleryManifest
      .flatMap((gallery) =>
        gallery.photos.map((photo) => `${gallery.folder}/${photo.filename}`),
      )
      .sort();

    expect(galleryManifest).toHaveLength(2);
    expect(manifestIdentities).toHaveLength(5);
    expect(databaseIdentities).toEqual(manifestIdentities);
  });

  test('distinguishes order placeholders from genuinely configured galleries', async () => {
    const database = await migratedDatabase();
    database
      .prepare(
        `INSERT INTO galleries
          (folder_key, title, introduction, cover_filename, sort_order, status)
         VALUES (?, '', '', NULL, ?, 'draft')`,
      )
      .run('nova-slozka', 2);

    expect(
      database
        .prepare(
          `SELECT folder_key, metadata_configured FROM galleries
           ORDER BY sort_order`,
        )
        .all(),
    ).toEqual([
      { folder_key: 'toulky-krajinou', metadata_configured: 1 },
      { folder_key: 'ticha-setkani', metadata_configured: 1 },
      { folder_key: 'nova-slozka', metadata_configured: 0 },
    ]);
  });

  test('backfills a blank legacy gallery with photo metadata as configured', async () => {
    const database = await initialDatabase();
    database
      .prepare(
        `INSERT INTO galleries
          (folder_key, title, introduction, cover_filename, sort_order, status)
         VALUES (?, '', '', NULL, ?, 'draft')`,
      )
      .run('ulozeny-koncept', 2);
    database
      .prepare(
        `INSERT INTO photo_metadata
          (folder_key, filename, alt_text, caption, sort_order)
         VALUES (?, ?, '', NULL, 0)`,
      )
      .run('ulozeny-koncept', 'foto.jpg');

    database.exec(
      await readFile(resolve('migrations/0002_gallery_configured.sql'), 'utf8'),
    );

    expect(
      database
        .prepare(
          `SELECT metadata_configured FROM galleries
           WHERE folder_key = ?`,
        )
        .get('ulozeny-koncept'),
    ).toEqual({ metadata_configured: 1 });
  });
});
