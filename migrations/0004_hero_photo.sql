-- Nastavení celého webu, vždy jediný řádek.
CREATE TABLE site_settings (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
  -- Fotografie v záhlaví webu; NULL = úvodní fotografie první galerie.
  hero_photo_id TEXT REFERENCES photos(id) ON UPDATE CASCADE ON DELETE SET NULL
);

INSERT INTO site_settings (id) VALUES (1);
