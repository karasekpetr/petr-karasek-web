export interface Photo {
  id: string;
  src: string;
  width: number;
  height: number;
  alt: string;
  caption?: string;
}

export interface Gallery {
  slug: string;
  title: string;
  intro: string;
  thumbnail: Photo;
  photos: Photo[];
}

const forestLake: Photo = {
  id: 'lesni-jezero',
  src: new URL('../data/img1.jpeg', import.meta.url).href,
  width: 2_560,
  height: 1_544,
  alt: 'Lesní cesta vedoucí k horskému jezeru',
  caption: 'Cesta k hladině mezi stromy.',
};

const pelican: Photo = {
  id: 'pelikan',
  src: new URL('../data/img2.webp', import.meta.url).href,
  width: 1_360,
  height: 900,
  alt: 'Detail pelikána v měkkém světle',
  caption: 'Krátké setkání z bezprostřední blízkosti.',
};

const meadow: Photo = {
  id: 'vecerni-louka',
  src: new URL('../data/img3.jpeg', import.meta.url).href,
  width: 678,
  height: 452,
  alt: 'Luční květy osvětlené zapadajícím sluncem',
  caption: 'Poslední světlo v trávě.',
};

const waterLily: Photo = {
  id: 'leknin',
  src: new URL('../data/img4.jpg', import.meta.url).href,
  width: 625,
  height: 350,
  alt: 'Bílý leknín na tmavé vodní hladině',
  caption: 'Ticho na hladině.',
};

const alpineLake: Photo = {
  id: 'horske-jezero',
  src: new URL('../data/img5.jpg', import.meta.url).href,
  width: 1_200,
  height: 630,
  alt: 'Horské jezero pod dramatickou večerní oblohou',
  caption: 'Modrá hodina pod horami.',
};

export const galleries: Gallery[] = [
  {
    slug: 'toulky-krajinou',
    title: 'Toulky krajinou',
    intro:
      'Cesty, na kterých není kam spěchat. Série o krajině, proměnlivém světle a chvílích, kdy stačí zastavit a dívat se.',
    thumbnail: forestLake,
    photos: [forestLake, alpineLake, meadow],
  },
  {
    slug: 'ticha-setkani',
    title: 'Tichá setkání',
    intro:
      'Portréty tvorů i drobných okamžiků, které se objeví bez varování. Blízkost, klid a pozornost věnovaná jednomu pohledu.',
    thumbnail: pelican,
    photos: [pelican, waterLily, meadow],
  },
  {
    slug: 'vecerni-svetlo',
    title: 'Večerní světlo',
    intro:
      'Krátký čas mezi dnem a nocí mění známá místa. Teplé protisvětlo pomalu ustupuje modři a krajina získává jiný rytmus.',
    thumbnail: meadow,
    photos: [meadow, alpineLake, forestLake],
  },
  {
    slug: 'voda-a-klid',
    title: 'Voda a klid',
    intro:
      'Odraz, pohyb a ticho. Fotografie vody zachycují prostor, který se každou vteřinou mění, a přesto působí neměnně.',
    thumbnail: waterLily,
    photos: [waterLily, forestLake, alpineLake],
  },
  {
    slug: 'modra-hodina',
    title: 'Modrá hodina',
    intro:
      'Okamžiky po západu slunce, kdy barvy ztichnou a světlo zůstává déle, než bychom čekali. Série na hraně dne a noci.',
    thumbnail: alpineLake,
    photos: [alpineLake, meadow, waterLily],
  },
];

export function getGallery(slug: string): Gallery | undefined {
  return galleries.find((gallery) => gallery.slug === slug);
}
