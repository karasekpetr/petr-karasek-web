PRAGMA foreign_keys = ON;

CREATE TABLE galleries (
  folder_key TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  introduction TEXT NOT NULL,
  cover_filename TEXT,
  sort_order INTEGER NOT NULL CHECK (sort_order >= 0),
  status TEXT NOT NULL CHECK (status IN ('draft', 'published', 'archived'))
);

CREATE TABLE photo_metadata (
  folder_key TEXT NOT NULL,
  filename TEXT NOT NULL,
  alt_text TEXT NOT NULL,
  caption TEXT,
  sort_order INTEGER NOT NULL CHECK (sort_order >= 0),
  PRIMARY KEY (folder_key, filename),
  FOREIGN KEY (folder_key) REFERENCES galleries(folder_key) ON DELETE CASCADE
);

INSERT INTO galleries (
  folder_key,
  title,
  introduction,
  cover_filename,
  sort_order,
  status
) VALUES
  (
    'toulky-krajinou',
    'Toulky krajinou',
    'Cesty, na kterých není kam spěchat. Série o krajině, proměnlivém světle a chvílích, kdy stačí zastavit a dívat se.',
    'img1.jpeg',
    0,
    'published'
  ),
  (
    'ticha-setkani',
    'Tichá setkání',
    'Portréty tvorů i drobných okamžiků, které se objeví bez varování. Blízkost, klid a pozornost věnovaná jednomu pohledu.',
    'img2.webp',
    1,
    'published'
  );

INSERT INTO photo_metadata (
  folder_key,
  filename,
  alt_text,
  caption,
  sort_order
) VALUES
  (
    'toulky-krajinou',
    'img1.jpeg',
    'Lesní cesta vedoucí k horskému jezeru',
    'Cesta k hladině mezi stromy.',
    0
  ),
  (
    'toulky-krajinou',
    'img5.jpg',
    'Horské jezero pod dramatickou večerní oblohou',
    'Modrá hodina pod horami.',
    1
  ),
  (
    'toulky-krajinou',
    'img3.jpeg',
    'Luční květy osvětlené zapadajícím sluncem',
    'Poslední světlo v trávě.',
    2
  ),
  (
    'ticha-setkani',
    'img2.webp',
    'Detail pelikána v měkkém světle',
    'Krátké setkání z bezprostřední blízkosti.',
    0
  ),
  (
    'ticha-setkani',
    'img4.jpg',
    'Bílý leknín na tmavé vodní hladině',
    'Ticho na hladině.',
    1
  );
