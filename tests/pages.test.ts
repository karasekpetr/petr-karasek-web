// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';

import type { PublicGallery } from '../src/gallery-types';

const galleries: PublicGallery[] = [
  {
    folderKey: 'toulky-krajinou',
    title: 'Toulky krajinou',
    introduction: 'Cesty, na kterých není kam spěchat.',
    cover: {
      id: 'img1.jpeg',
      url: '/galleries/toulky-krajinou/img1.jpeg',
      thumbUrl: '/galleries/toulky-krajinou/img1-nahled.jpeg',
      width: 1200,
      height: 800,
      alt: 'Lesní cesta vedoucí k horskému jezeru',
    },
    photos: [
      {
        id: 'img1.jpeg',
        url: '/galleries/toulky-krajinou/img1.jpeg',
        thumbUrl: '/galleries/toulky-krajinou/img1-nahled.jpeg',
        width: 1200,
        height: 800,
        alt: 'Lesní cesta vedoucí k horskému jezeru',
      },
      {
        id: 'img5.jpg',
        url: '/galleries/toulky-krajinou/img5.jpg',
        thumbUrl: '/galleries/toulky-krajinou/img5-nahled.jpg',
        width: 900,
        height: 1200,
        alt: 'Horské jezero pod večerní oblohou',
      },
      {
        id: 'img3.jpeg',
        url: '/galleries/toulky-krajinou/img3.jpeg',
        thumbUrl: '/galleries/toulky-krajinou/img3-nahled.jpeg',
        width: 1200,
        height: 800,
        alt: 'Louka v posledním světle',
      },
    ],
  },
  {
    folderKey: 'ticha-setkani',
    title: 'Tichá setkání',
    introduction: 'Blízkost, klid a pozornost.',
    cover: {
      id: 'img2.webp',
      url: '/galleries/ticha-setkani/img2.webp',
      thumbUrl: '/galleries/ticha-setkani/img2-nahled.webp',
      width: 900,
      height: 1200,
      alt: 'Detail pelikána v měkkém světle',
    },
    photos: [
      {
        id: 'img2.webp',
        url: '/galleries/ticha-setkani/img2.webp',
        thumbUrl: '/galleries/ticha-setkani/img2-nahled.webp',
        width: 900,
        height: 1200,
        alt: 'Detail pelikána v měkkém světle',
      },
      {
        id: 'img4.jpg',
        url: '/galleries/ticha-setkani/img4.jpg',
        thumbUrl: '/galleries/ticha-setkani/img4-nahled.jpg',
        width: 1200,
        height: 800,
        alt: 'Bílý leknín na vodní hladině',
      },
    ],
  },
];

function homeMarkup(): void {
  document.body.innerHTML = '<div data-gallery-navigation></div>';
}

function galleryMarkup(): void {
  document.body.innerHTML = `
    <main data-gallery-page>
      <section data-gallery-heading></section>
      <section data-photo-grid></section>
    </main>
  `;
}

afterEach(() => {
  document.body.innerHTML = '';
  document.title = '';
  vi.restoreAllMocks();
});

describe('veřejné stránky', () => {
  test('vykreslí přesně dvě API galerie a pět unikátních fotografií bez statického katalogu', async () => {
    const { renderGalleryNavigation } = await import('../src/home');
    homeMarkup();

    renderGalleryNavigation(document, galleries);

    const links = [
      ...document.querySelectorAll<HTMLAnchorElement>('[data-gallery-card]'),
    ];
    expect(links).toHaveLength(2);
    expect(
      new Set(galleries.flatMap((gallery) => gallery.photos.map((photo) => photo.url)))
        .size,
    ).toBe(5);
    expect(links[0].href).toContain('/gallery?slug=toulky-krajinou');
    expect(links[0].querySelector('img')?.alt).toBe(
      'Lesní cesta vedoucí k horskému jezeru',
    );
    expect(links[0].textContent).toContain('Toulky krajinou');
    expect(links[0].textContent).toContain('3 fotografie');
  });

  test('kartu fotografie na výšku mírně ořízne, aby se vešel název', async () => {
    const { renderGalleryNavigation } = await import('../src/home');
    homeMarkup();
    renderGalleryNavigation(document, galleries);
    const ratios = [
      ...document.querySelectorAll<HTMLElement>('[data-gallery-card]'),
    ].map((card) => Number(card.dataset.width) / Number(card.dataset.height));
    expect(ratios).toEqual([1.5, 1]);
  });

  test('do záhlaví dá vybranou fotku, až když je načtená', async () => {
    const { renderHeroPhoto } = await import('../src/home');
    document.body.innerHTML =
      '<section class="home-hero"><img data-hero-photo hidden></section>';
    const image = document.querySelector('img')!;
    renderHeroPhoto(document, null);
    expect(image.hasAttribute('src')).toBe(false);

    renderHeroPhoto(document, galleries[1].photos[1]);
    expect(image.getAttribute('src')).toBe(galleries[1].photos[1].url);
    expect(image.hidden).toBe(true);
    image.dispatchEvent(new Event('load'));
    expect(image.hidden).toBe(false);
    expect(document.querySelector('.home-hero--photo')).not.toBeNull();
  });

  test('na konci galerie nabídne další, po poslední první', async () => {
    const { loadNextGallery } = await import('../src/gallery-page');
    const next = async (folderKey: string, items = galleries) => {
      document.body.innerHTML = '<nav data-next-gallery hidden></nav>';
      await loadNextGallery(document, folderKey, async () =>
        Response.json({ galleries: items }),
      );
      return document.querySelector('a')?.getAttribute('href');
    };
    expect(await next('toulky-krajinou')).toBe('/gallery?slug=ticha-setkani');
    expect(document.querySelector('nav')!.hidden).toBe(false);
    expect(await next('ticha-setkani')).toBe('/gallery?slug=toulky-krajinou');
    expect(await next('toulky-krajinou', galleries.slice(0, 1))).toBeUndefined();
  });

  test('ukáže načítání a po odpovědi vykreslí katalog z veřejného API', async () => {
    const { loadHomePage } = await import('../src/home');
    homeMarkup();
    let resolveResponse!: (response: Response) => void;
    const request = vi.fn(
      () => new Promise<Response>((resolve) => (resolveResponse = resolve)),
    );

    const loading = loadHomePage(document, request);
    expect(document.querySelector('[role="status"]')?.textContent).toContain(
      'Načítám galerie',
    );

    resolveResponse(Response.json({ galleries }));
    await loading;

    expect(request).toHaveBeenCalledWith('/api/public/galleries');
    expect(document.querySelectorAll('[data-gallery-card]')).toHaveLength(2);
  });

  test('při chybě nebo neplatných metadatech ukáže českou chybu bez záložních galerií', async () => {
    const { loadHomePage } = await import('../src/home');
    homeMarkup();

    await loadHomePage(
      document,
      vi.fn(async () => Response.json({ galleries: [{ title: 'Neplatná' }] })),
    );

    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      'Galerie se nepodařilo načíst',
    );
    expect(document.querySelectorAll('[data-gallery-card]')).toHaveLength(0);
  });

  test('vykreslí úvod galerie a přístupné ovládací prvky fotografií', async () => {
    const { renderGalleryContent } = await import('../src/gallery-page');
    galleryMarkup();

    renderGalleryContent(document, galleries[0]);

    expect(document.title).toBe('Toulky krajinou — Petr Karásek');
    expect(document.querySelector('h1')?.textContent).toBe('Toulky krajinou');
    expect(document.querySelector('[data-gallery-intro]')?.textContent).toContain(
      'není kam spěchat',
    );
    expect(document.querySelectorAll('[data-photo-index]')).toHaveLength(3);
    expect(
      document.querySelector('[data-photo-index="0"]')?.getAttribute('aria-label'),
    ).toBe('Zobrazit fotografii: Lesní cesta vedoucí k horskému jezeru');
  });

  test('na detailu načte zakódovaný klíč složky a ukáže stav načítání', async () => {
    const { loadGalleryPage } = await import('../src/gallery-page');
    galleryMarkup();
    let resolveResponse!: (response: Response) => void;
    const request = vi.fn(
      () => new Promise<Response>((resolve) => (resolveResponse = resolve)),
    );

    const loading = loadGalleryPage(document, 'toulky krajinou', request);
    expect(document.querySelector('[role="status"]')?.textContent).toContain(
      'Načítám galerii',
    );

    resolveResponse(Response.json({ gallery: galleries[0] }));
    await loading;

    expect(request).toHaveBeenCalledWith('/api/public/galleries/toulky%20krajinou');
    expect(document.querySelector('h1')?.textContent).toBe('Toulky krajinou');
  });

  test('pro chybějící slug nebo odpověď 404 nabídne užitečný návrat domů', async () => {
    const { loadGalleryPage } = await import('../src/gallery-page');
    galleryMarkup();
    const request = vi.fn(async () =>
      Response.json({ error: 'Galerie nebyla nalezena.' }, { status: 404 }),
    );

    await loadGalleryPage(document, 'neni', request);

    expect(document.querySelector('h1')?.textContent).toBe('Galerie nebyla nalezena');
    expect(document.querySelector('a')?.getAttribute('href')).toBe('index.html');
  });

  test('síťovou chybu detailu oznámí česky', async () => {
    const { loadGalleryPage } = await import('../src/gallery-page');
    galleryMarkup();

    await loadGalleryPage(
      document,
      'toulky-krajinou',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );

    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      'Galerii se nepodařilo načíst',
    );
  });
});
