-- Texty stránek změněné v administraci. Chybějící řádek = původní znění ze stránky.
CREATE TABLE site_texts (
  text_key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL CHECK (length(value) > 0)
);
