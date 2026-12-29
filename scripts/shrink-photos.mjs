/**
 * Zmenší dříve nahrané fotografie na velikosti, které dnes vytváří administrace.
 *
 *   node scripts/shrink-photos.mjs <devel|ostry> <klon repozitáře photos> <výstupní složka>
 *
 * Do klonu jen přidá nové soubory pod novými názvy, do databáze nezapisuje. Postup:
 * odeslat klon na GitHub, počkat na nasazení, spustit vytvořené photos.sql a teprve
 * potom smazat soubory z old-files.txt.
 */
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import sharp from 'sharp';

import { FULL_SIZE, THUMB_SIZE } from '../src/admin-images.ts';

const [environment, repository, output] = process.argv.slice(2);
const folders = { devel: 'devel/', ostry: '' };
if (!(environment in folders) || !repository || !output) {
  throw new Error('Použití: shrink-photos.mjs <devel|ostry> <klon photos> <výstup>');
}
const folder = folders[environment];

const rows = JSON.parse(
  execFileSync(
    process.execPath,
    [
      'node_modules/wrangler/bin/wrangler.js',
      ...['d1', 'execute', 'DB', '--remote', '--json'],
      `--env=${environment === 'devel' ? 'devel' : ''}`,
      ...['--command', 'SELECT * FROM photos ORDER BY folder_key, sort_order'],
    ],
    { encoding: 'utf8' },
  ),
)[0].results;

const statements = [];
const oldFiles = [];
for (const row of rows) {
  const thumbSize = row.width < row.height ? THUMB_SIZE.portrait : THUMB_SIZE.landscape;
  const fits =
    Math.max(row.width, row.height) <= FULL_SIZE &&
    Math.max(row.thumb_width, row.thumb_height) <= thumbSize;
  if (fits) continue;

  const id = randomBytes(16).toString('hex');
  const source = join(repository, 'public', row.file_path);
  const save = async (suffix, size, quality) => {
    const path = `${folder}${row.folder_key}/${id}${suffix}.webp`;
    const target = join(repository, 'public', path);
    mkdirSync(dirname(target), { recursive: true });
    const { width, height } = await sharp(source)
      .resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true })
      .webp({ quality })
      .toFile(target);
    return { path, width, height };
  };
  const full = await save('', FULL_SIZE, 80);
  const thumb = await save('-nahled', thumbSize, 75);
  statements.push(
    `UPDATE galleries SET cover_photo_id = '${id}' WHERE cover_photo_id = '${row.id}';`,
    `UPDATE photos SET id = '${id}', file_path = '${full.path}', width = ${full.width},` +
      ` height = ${full.height}, thumb_path = '${thumb.path}',` +
      ` thumb_width = ${thumb.width}, thumb_height = ${thumb.height}` +
      ` WHERE id = '${row.id}';`,
  );
  // Testovací web může ukazovat i soubory ostrého webu, ty se mazat nesmí.
  oldFiles.push(
    ...[row.file_path, row.thumb_path].filter((path) => path.startsWith(folder)),
  );
}

mkdirSync(output, { recursive: true });
writeFileSync(join(output, 'photos.sql'), `${statements.join('\n')}\n`);
writeFileSync(
  join(output, 'old-files.txt'),
  oldFiles.map((path) => `public/${path}\n`).join(''),
);
console.log(`Fotografií: ${rows.length}, zmenšeno: ${statements.length / 2}`);
