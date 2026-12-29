-- Fotografie nově žijí v privátním repozitáři karasekpetr/photos.
-- Tabulka photo_metadata a sloupce cover_filename a metadata_configured zůstávají,
-- aby během nasazení fungovala i předchozí verze webu.
ALTER TABLE galleries ADD COLUMN cover_photo_id TEXT;

CREATE TABLE photos (
  id TEXT PRIMARY KEY NOT NULL,
  folder_key TEXT NOT NULL,
  original_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  width INTEGER NOT NULL CHECK (width > 0),
  height INTEGER NOT NULL CHECK (height > 0),
  thumb_path TEXT NOT NULL,
  thumb_width INTEGER NOT NULL CHECK (thumb_width > 0),
  thumb_height INTEGER NOT NULL CHECK (thumb_height > 0),
  alt_text TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL CHECK (sort_order >= 0),
  -- 0 = soubor je v repozitáři, ale ještě se nenasadil
  ready INTEGER NOT NULL DEFAULT 0 CHECK (ready IN (0, 1)),
  FOREIGN KEY (folder_key) REFERENCES galleries(folder_key) ON DELETE CASCADE
);

CREATE INDEX photos_by_gallery ON photos (folder_key, sort_order);
CREATE INDEX photos_pending ON photos (ready) WHERE ready = 0;

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  github_id INTEGER NOT NULL,
  login TEXT NOT NULL,
  -- GitHub token zašifrovaný klíčem odvozeným z cookie, samotná databáze ho nevydá
  encrypted_token TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

WITH files (id, folder_key, filename, width, height, thumb_width, thumb_height) AS (
  VALUES
    ('8f0caf75acc576279dc6f68eb7d3b442', 'toulky-krajinou', 'img1.jpeg', 2560, 1544, 1280, 772),
    ('da1c675f7c4de556255fd831dcdee21d', 'toulky-krajinou', 'img5.jpg', 1200, 630, 1200, 630),
    ('fc28a3e29d0e1940bd10b4a27143b16f', 'toulky-krajinou', 'img3.jpeg', 678, 452, 678, 452),
    ('d4cbc6a46c3b64e4176831dd5f8ea0ef', 'ticha-setkani', 'img2.webp', 1360, 900, 1280, 847),
    ('0b65498e3cde0f43531fca12af8aef74', 'ticha-setkani', 'img4.jpg', 625, 350, 625, 350)
)
INSERT INTO photos (
  id, folder_key, original_name, file_path, width, height,
  thumb_path, thumb_width, thumb_height, alt_text, caption, sort_order, ready
)
SELECT
  files.id,
  files.folder_key,
  files.filename,
  files.folder_key || '/' || files.id || '.webp',
  files.width,
  files.height,
  files.folder_key || '/' || files.id || '-nahled.webp',
  files.thumb_width,
  files.thumb_height,
  photo_metadata.alt_text,
  COALESCE(photo_metadata.caption, ''),
  photo_metadata.sort_order,
  1
FROM files
JOIN photo_metadata
  ON photo_metadata.folder_key = files.folder_key
  AND photo_metadata.filename = files.filename;

UPDATE galleries
SET cover_photo_id = (
  SELECT photos.id
  FROM photos
  WHERE photos.folder_key = galleries.folder_key
    AND photos.original_name = galleries.cover_filename
);
