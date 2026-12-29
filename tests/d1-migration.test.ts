import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, test } from 'vitest';

import { applyMigrations, migrationFiles } from './helpers/sqlite-d1';

const databases: DatabaseSync[] = [];

function database(files = migrationFiles): DatabaseSync {
  const result = new DatabaseSync(':memory:');
  databases.push(result);
  result.exec('PRAGMA foreign_keys = ON');
  applyMigrations(result, files);
  return result;
}

afterEach(() => {
  for (const item of databases.splice(0)) item.close();
});

describe('migrace D1', () => {
  test('převedou výchozí galerie a texty na fotografie z repozitáře photos', () => {
    const rows = database()
      .prepare(
        `SELECT galleries.title, galleries.status, photos.original_name, photos.alt_text,
           photos.caption, photos.ready, photos.id = galleries.cover_photo_id AS cover
         FROM photos JOIN galleries USING (folder_key)
         ORDER BY galleries.sort_order, photos.sort_order`,
      )
      .all();

    expect(rows.map((row) => [row.title, row.original_name, row.cover])).toEqual([
      ['Toulky krajinou', 'img1.jpeg', 1],
      ['Toulky krajinou', 'img5.jpg', 0],
      ['Toulky krajinou', 'img3.jpeg', 0],
      ['Tichá setkání', 'img2.webp', 1],
      ['Tichá setkání', 'img4.jpg', 0],
    ]);
    expect(rows.every((row) => row.ready === 1 && row.status === 'published')).toBe(
      true,
    );
    expect(rows[0].alt_text).toBe('Lesní cesta vedoucí k horskému jezeru');
    expect(rows[0].caption).toBe('Cesta k hladině mezi stromy.');
  });

  test('zachovají texty upravené před převodem', () => {
    const result = database(migrationFiles.slice(0, 2));
    result.exec("UPDATE photo_metadata SET alt_text = 'Nový', caption = NULL");
    applyMigrations(result, migrationFiles.slice(2));

    expect(
      result.prepare('SELECT DISTINCT alt_text, caption FROM photos').all(),
    ).toEqual([{ alt_text: 'Nový', caption: '' }]);
  });

  test('fotka v záhlaví následuje změnu ID a po smazání se výběr zruší', () => {
    const result = database();
    const hero = () =>
      result.prepare('SELECT hero_photo_id FROM site_settings').get()?.hero_photo_id;
    const [first] = result.prepare('SELECT id FROM photos').all();
    expect(hero()).toBeNull();

    result.prepare('UPDATE site_settings SET hero_photo_id = ?').run(first.id);
    result.prepare("UPDATE photos SET id = 'nove' WHERE id = ?").run(first.id);
    expect(hero()).toBe('nove');
    result.exec("DELETE FROM photos WHERE id = 'nove'");
    expect(hero()).toBeNull();
    expect(() => result.exec('INSERT INTO site_settings (id) VALUES (2)')).toThrow(
      /CHECK/,
    );
  });

  test('texty stránek začínají prázdné a prázdný text neuloží', () => {
    const result = database();
    expect(result.prepare('SELECT * FROM site_texts').all()).toEqual([]);
    expect(() => result.exec("INSERT INTO site_texts VALUES ('klic', '')")).toThrow(
      /CHECK/,
    );
  });

  test('hlídají stav galerie, rozměry a vazbu fotografie na galerii', () => {
    const result = database();
    const insert = (gallery: string, width: number) =>
      result
        .prepare(
          `INSERT INTO photos (id, folder_key, original_name, file_path, width, height,
             thumb_path, thumb_width, thumb_height, sort_order)
           VALUES ('x', ?, 'x', 'x', ?, 1, 'x', 1, 1, 0)`,
        )
        .run(gallery, width);

    expect(() => result.exec("UPDATE galleries SET status = 'hidden'")).toThrow(
      /CHECK/,
    );
    expect(() => insert('neexistuje', 1)).toThrow(/FOREIGN KEY/);
    expect(() => insert('ticha-setkani', 0)).toThrow(/CHECK/);
  });
});
