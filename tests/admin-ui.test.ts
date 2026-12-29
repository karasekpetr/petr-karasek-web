// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';

import type { AdminGallery } from '../src/admin-types';

const catalog: AdminGallery[] = [
  {
    folderKey: 'toulky-krajinou',
    title: 'Toulky krajinou',
    introduction: 'Úvod ke krajině',
    coverFilename: 'img1.jpeg',
    order: 0,
    status: 'draft',
    configured: true,
    folderMissing: false,
    warnings: ['Ukázkové upozornění'],
    photos: [
      {
        id: 'img1.jpeg',
        filename: 'img1.jpeg',
        url: '/galleries/toulky-krajinou/img1.jpeg',
        width: 1200,
        height: 800,
        mimeType: 'image/jpeg',
        alt: 'Lesní cesta',
        caption: null,
        order: 0,
        missing: false,
      },
      {
        id: 'img5.jpg',
        filename: 'img5.jpg',
        url: '/galleries/toulky-krajinou/img5.jpg',
        width: 900,
        height: 1200,
        mimeType: 'image/jpeg',
        alt: 'Horské jezero',
        caption: 'Večer',
        order: 1,
        missing: false,
      },
      {
        id: 'img3.jpeg',
        filename: 'img3.jpeg',
        url: '/galleries/toulky-krajinou/img3.jpeg',
        width: 1200,
        height: 800,
        mimeType: 'image/jpeg',
        alt: 'Louka',
        caption: null,
        order: 2,
        missing: false,
      },
    ],
  },
  {
    folderKey: 'ticha-setkani',
    title: 'Tichá setkání',
    introduction: 'Úvod k setkáním',
    coverFilename: 'img2.webp',
    order: 1,
    status: 'published',
    configured: true,
    folderMissing: false,
    warnings: [],
    photos: [
      {
        id: 'img2.webp',
        filename: 'img2.webp',
        url: '/galleries/ticha-setkani/img2.webp',
        width: 900,
        height: 1200,
        mimeType: 'image/webp',
        alt: 'Pelikán',
        caption: null,
        order: 0,
        missing: false,
      },
      {
        id: 'img4.jpg',
        filename: 'img4.jpg',
        url: '/galleries/ticha-setkani/img4.jpg',
        width: 1200,
        height: 800,
        mimeType: 'image/jpeg',
        alt: 'Leknín',
        caption: null,
        order: 1,
        missing: false,
      },
    ],
  },
];

interface RecordedRequest {
  url: string;
  init?: RequestInit;
}

function adminMarkup(): void {
  document.body.innerHTML = `
    <main data-admin-page>
      <div data-admin-status aria-live="polite"></div>
      <div data-admin-catalog></div>
    </main>
  `;
}

function api(options: { saveStatus?: number } = {}) {
  const calls: RecordedRequest[] = [];
  const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === '/api/admin/catalog') return Response.json({ galleries: catalog });
    if (options.saveStatus && options.saveStatus >= 400) {
      return Response.json(
        { error: 'Server odmítl změnu.' },
        { status: options.saveStatus },
      );
    }
    return Response.json({ ok: true });
  });
  return { calls, request };
}

function catalogWithStalePhoto(): AdminGallery[] {
  const staleCatalog = structuredClone(catalog);
  staleCatalog[0].warnings.push(
    'Soubor „stary.jpg“ chybí ve složce galerie „toulky-krajinou“.',
  );
  staleCatalog[0].photos.push({
    id: 'stary.jpg',
    filename: 'stary.jpg',
    url: null,
    width: null,
    height: null,
    mimeType: null,
    alt: 'Původní alternativní text',
    caption: 'Původní popisek',
    order: 3,
    missing: true,
  });
  return staleCatalog;
}

function form(folderKey: string): HTMLFormElement {
  const result = document.querySelector<HTMLFormElement>(
    `[data-gallery-form][data-folder-key="${folderKey}"]`,
  );
  if (!result) throw new Error(`Formulář ${folderKey} nebyl nalezen.`);
  return result;
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('administrace galerií', () => {
  test('ukáže načítání a vykreslí všechny složky, české popisky a upozornění', async () => {
    const { createAdminApp } = await import('../src/admin');
    adminMarkup();
    let resolveResponse!: (response: Response) => void;
    const request = vi.fn(
      () => new Promise<Response>((resolve) => (resolveResponse = resolve)),
    );
    const app = createAdminApp(
      document,
      request,
      vi.fn(() => true),
    );

    const loading = app.load();
    expect(document.querySelector('[data-admin-status]')?.textContent).toContain(
      'Načítám katalog',
    );
    resolveResponse(Response.json({ galleries: catalog }));
    await loading;

    expect(document.querySelectorAll('[data-gallery-form]')).toHaveLength(2);
    expect(document.body.textContent).toContain('Klíč složky: toulky-krajinou');
    expect(document.body.textContent).toContain('Alternativní text');
    expect(document.body.textContent).toContain('Ukázkové upozornění');
  });

  test('výchozí požadavek nevolá nativní fetch jako metodu administrace', async () => {
    const { createAdminApp } = await import('../src/admin');
    adminMarkup();
    vi.stubGlobal('fetch', async function (this: unknown) {
      if (this !== undefined && this !== globalThis) {
        throw new TypeError(
          "Failed to execute 'fetch' on 'Window': Illegal invocation",
        );
      }
      return Response.json({ galleries: catalog });
    });

    await createAdminApp(document).load();

    expect(document.querySelectorAll('[data-gallery-form]')).toHaveLength(2);
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  test('rozliší chybu přihlášení od síťové chyby katalogu', async () => {
    const { createAdminApp } = await import('../src/admin');
    adminMarkup();
    const authApp = createAdminApp(
      document,
      vi.fn(async () =>
        Response.json({ error: 'Přihlášení správce chybí.' }, { status: 401 }),
      ),
      vi.fn(() => true),
    );
    await authApp.load();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      'Přihlášení správce',
    );

    adminMarkup();
    const networkApp = createAdminApp(
      document,
      vi.fn(async () => {
        throw new Error('offline');
      }),
      vi.fn(() => true),
    );
    await networkApp.load();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      'Zkontrolujte připojení',
    );
  });

  test('uloží upravený úplný dokument včetně náhledu, stavu a pořadí fotografií', async () => {
    const { createAdminApp } = await import('../src/admin');
    adminMarkup();
    const { calls, request } = api();
    const app = createAdminApp(
      document,
      request,
      vi.fn(() => true),
    );
    await app.load();
    const galleryForm = form('toulky-krajinou');
    galleryForm.querySelector<HTMLInputElement>('[name="title"]')!.value =
      'Nové krajiny';
    galleryForm.querySelector<HTMLTextAreaElement>('[name="introduction"]')!.value =
      'Nový úvod galerie';
    galleryForm.querySelector<HTMLInputElement>('[data-photo-alt="img5.jpg"]')!.value =
      'Jezero po západu slunce';
    galleryForm.querySelector<HTMLTextAreaElement>(
      '[data-photo-caption="img1.jpeg"]',
    )!.value = 'Cesta mezi stromy';
    galleryForm
      .querySelector<HTMLInputElement>('[name="coverFilename"][value="img5.jpg"]')!
      .click();
    galleryForm.querySelector<HTMLSelectElement>('[name="status"]')!.value =
      'published';
    galleryForm
      .querySelector<HTMLSelectElement>('[name="status"]')!
      .dispatchEvent(new Event('change', { bubbles: true }));
    galleryForm
      .querySelector<HTMLButtonElement>(
        '[data-photo-filename="img5.jpg"] [data-move-photo="up"]',
      )!
      .click();

    form('toulky-krajinou')
      .querySelector<HTMLButtonElement>('[type="submit"]')!
      .click();
    await app.whenIdle();

    const save = calls.find((call) =>
      call.url.endsWith('/api/admin/galleries/toulky-krajinou'),
    );
    expect(save?.init?.method).toBe('PUT');
    expect(JSON.parse(String(save?.init?.body))).toEqual({
      title: 'Nové krajiny',
      introduction: 'Nový úvod galerie',
      coverFilename: 'img5.jpg',
      order: 0,
      status: 'published',
      purgeStaleMetadata: false,
      photos: [
        {
          filename: 'img5.jpg',
          alt: 'Jezero po západu slunce',
          caption: 'Večer',
          order: 0,
        },
        {
          filename: 'img1.jpeg',
          alt: 'Lesní cesta',
          caption: 'Cesta mezi stromy',
          order: 1,
        },
        { filename: 'img3.jpeg', alt: 'Louka', caption: null, order: 2 },
      ],
    });
    expect(document.querySelector('[data-admin-status]')?.textContent).toContain(
      'byla uložena',
    );
  });

  test('běžné uložení viditelně nabízí, ale nemaže zastaralá metadata', async () => {
    const { createAdminApp } = await import('../src/admin');
    adminMarkup();
    const calls: RecordedRequest[] = [];
    const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      if (String(input) === '/api/admin/catalog') {
        return Response.json({ galleries: catalogWithStalePhoto() });
      }
      return Response.json({ ok: true });
    });
    const confirmAction = vi.fn(() => true);
    const app = createAdminApp(document, request, confirmAction);
    await app.load();

    const galleryForm = form('toulky-krajinou');
    const purge = galleryForm.querySelector<HTMLInputElement>(
      '[name="purgeStaleMetadata"]',
    );
    expect(purge).toBeTruthy();
    expect(purge?.checked).toBe(false);
    expect(galleryForm.textContent).toContain('Trvale odstranit zastaralá metadata');

    galleryForm.querySelector<HTMLButtonElement>('[type="submit"]')!.click();
    await app.whenIdle();

    const save = calls.find((call) => call.init?.method === 'PUT');
    expect(JSON.parse(String(save?.init?.body)).purgeStaleMetadata).toBe(false);
    expect(confirmAction).not.toHaveBeenCalled();
  });

  test('zrušené potvrzení zastaralá metadata serveru neodešle', async () => {
    const { createAdminApp } = await import('../src/admin');
    adminMarkup();
    const calls: RecordedRequest[] = [];
    const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      if (String(input) === '/api/admin/catalog') {
        return Response.json({ galleries: catalogWithStalePhoto() });
      }
      return Response.json({ ok: true });
    });
    const confirmAction = vi.fn(() => false);
    const app = createAdminApp(document, request, confirmAction);
    await app.load();
    const galleryForm = form('toulky-krajinou');
    galleryForm.querySelector<HTMLInputElement>(
      '[name="purgeStaleMetadata"]',
    )!.checked = true;

    galleryForm.querySelector<HTMLButtonElement>('[type="submit"]')!.click();
    await app.whenIdle();

    expect(confirmAction).toHaveBeenCalledWith(
      expect.stringContaining('trvale odstranit zastaralá metadata'),
    );
    expect(calls.filter((call) => call.init?.method === 'PUT')).toHaveLength(0);
  });

  test('potvrzené odstranění odešle explicitní příznak serveru', async () => {
    const { createAdminApp } = await import('../src/admin');
    adminMarkup();
    const calls: RecordedRequest[] = [];
    const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      if (String(input) === '/api/admin/catalog') {
        return Response.json({ galleries: catalogWithStalePhoto() });
      }
      return Response.json({ ok: true });
    });
    const confirmAction = vi.fn(() => true);
    const app = createAdminApp(document, request, confirmAction);
    await app.load();
    const galleryForm = form('toulky-krajinou');
    galleryForm.querySelector<HTMLInputElement>(
      '[name="purgeStaleMetadata"]',
    )!.checked = true;

    galleryForm.querySelector<HTMLButtonElement>('[type="submit"]')!.click();
    await app.whenIdle();

    const save = calls.find((call) => call.init?.method === 'PUT');
    expect(confirmAction).toHaveBeenCalledOnce();
    expect(JSON.parse(String(save?.init?.body)).purgeStaleMetadata).toBe(true);
  });

  test('přesun fotografie zachová rozepsané změny v ostatních galeriích', async () => {
    const { createAdminApp } = await import('../src/admin');
    adminMarkup();
    const { request } = api();
    const app = createAdminApp(
      document,
      request,
      vi.fn(() => true),
    );
    await app.load();
    form('ticha-setkani').querySelector<HTMLInputElement>('[name="title"]')!.value =
      'Rozepsaná tichá setkání';

    form('toulky-krajinou')
      .querySelector<HTMLButtonElement>(
        '[data-photo-filename="img5.jpg"] [data-move-photo="up"]',
      )!
      .click();

    expect(
      form('ticha-setkani').querySelector<HTMLInputElement>('[name="title"]')?.value,
    ).toBe('Rozepsaná tichá setkání');
  });

  test('po přesunu fotografie vrátí fokus na její dostupné tlačítko pořadí', async () => {
    const { createAdminApp } = await import('../src/admin');
    adminMarkup();
    const { request } = api();
    const app = createAdminApp(
      document,
      request,
      vi.fn(() => true),
    );
    await app.load();

    form('toulky-krajinou')
      .querySelector<HTMLButtonElement>(
        '[data-photo-filename="img5.jpg"] [data-move-photo="up"]',
      )!
      .click();

    expect(document.activeElement).toBe(
      form('toulky-krajinou').querySelector<HTMLButtonElement>(
        '[data-photo-filename="img5.jpg"] [data-move-photo="down"]',
      ),
    );
  });

  test('změnou publikované galerie na koncept odešle stav draft', async () => {
    const { createAdminApp } = await import('../src/admin');
    adminMarkup();
    const { calls, request } = api();
    const app = createAdminApp(
      document,
      request,
      vi.fn(() => true),
    );
    await app.load();
    const galleryForm = form('ticha-setkani');
    const status = galleryForm.querySelector<HTMLSelectElement>('[name="status"]')!;
    status.value = 'draft';
    status.dispatchEvent(new Event('change', { bubbles: true }));
    galleryForm.querySelector<HTMLButtonElement>('[type="submit"]')!.click();
    await app.whenIdle();

    const save = calls.find((call) => call.url.endsWith('/ticha-setkani'));
    expect(JSON.parse(String(save?.init?.body)).status).toBe('draft');
  });

  test('přesun galerie pošle úplné aktuální pořadí složek', async () => {
    const { createAdminApp } = await import('../src/admin');
    adminMarkup();
    const { calls, request } = api();
    const app = createAdminApp(
      document,
      request,
      vi.fn(() => true),
    );
    await app.load();

    form('ticha-setkani')
      .querySelector<HTMLButtonElement>('[data-move-gallery="up"]')!
      .click();
    await app.whenIdle();

    const reorder = calls.find((call) => call.url.endsWith('/galleries/order'));
    expect(JSON.parse(String(reorder?.init?.body))).toEqual({
      folderKeys: ['ticha-setkani', 'toulky-krajinou'],
    });
    expect(
      document.querySelector('[data-gallery-form]')?.getAttribute('data-folder-key'),
    ).toBe('ticha-setkani');
  });

  test('pořadí galerií neobsahuje nakonfigurovanou galerii s chybějící složkou', async () => {
    const { createAdminApp } = await import('../src/admin');
    adminMarkup();
    const staleCatalog = structuredClone(catalog);
    staleCatalog.push({
      folderKey: 'chybejici-slozka',
      title: 'Chybějící galerie',
      introduction: '',
      coverFilename: null,
      order: 2,
      status: 'archived',
      configured: true,
      folderMissing: true,
      warnings: ['Složka galerie chybí.'],
      photos: [],
    });
    const calls: RecordedRequest[] = [];
    const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      if (String(input) === '/api/admin/catalog') {
        return Response.json({ galleries: staleCatalog });
      }
      return Response.json({ ok: true });
    });
    const app = createAdminApp(
      document,
      request,
      vi.fn(() => true),
    );
    await app.load();

    form('ticha-setkani')
      .querySelector<HTMLButtonElement>('[data-move-gallery="up"]')!
      .click();
    await app.whenIdle();

    const reorder = calls.find((call) => call.url.endsWith('/galleries/order'));
    expect(JSON.parse(String(reorder?.init?.body))).toEqual({
      folderKeys: ['ticha-setkani', 'toulky-krajinou'],
    });
    expect(form('chybejici-slozka').textContent).toContain('Složka galerie chybí');
  });

  test('během ukládání pořadí nepovolí další přesun a požadavky se nepředběhnou', async () => {
    const { createAdminApp } = await import('../src/admin');
    adminMarkup();
    let resolveOrder!: (response: Response) => void;
    let orderCalls = 0;
    const request = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/admin/catalog') {
        return Response.json({ galleries: catalog });
      }
      orderCalls += 1;
      if (orderCalls === 1) {
        return new Promise<Response>((resolve) => (resolveOrder = resolve));
      }
      return Response.json({ ok: true });
    });
    const app = createAdminApp(
      document,
      request,
      vi.fn(() => true),
    );
    await app.load();

    form('ticha-setkani')
      .querySelector<HTMLButtonElement>('[data-move-gallery="up"]')!
      .click();
    const secondMove = form('ticha-setkani').querySelector<HTMLButtonElement>(
      '[data-move-gallery="down"]',
    )!;
    secondMove.click();

    expect(secondMove.disabled).toBe(true);
    expect(orderCalls).toBe(1);
    resolveOrder(Response.json({ folderKeys: ['ticha-setkani', 'toulky-krajinou'] }));
    await app.whenIdle();
    expect(
      form('ticha-setkani').querySelector<HTMLButtonElement>(
        '[data-move-gallery="down"]',
      )?.disabled,
    ).toBe(false);
  });

  test('po chybě uložení vrátí pořadí galerií do posledního potvrzeného stavu', async () => {
    const { createAdminApp } = await import('../src/admin');
    adminMarkup();
    const request = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/admin/catalog') {
        return Response.json({ galleries: catalog });
      }
      return Response.json({ error: 'Pořadí nebylo uloženo.' }, { status: 500 });
    });
    const app = createAdminApp(
      document,
      request,
      vi.fn(() => true),
    );
    await app.load();

    form('ticha-setkani')
      .querySelector<HTMLButtonElement>('[data-move-gallery="up"]')!
      .click();
    await app.whenIdle();

    expect(
      document.querySelector('[data-gallery-form]')?.getAttribute('data-folder-key'),
    ).toBe('toulky-krajinou');
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      'Pořadí se nepodařilo uložit',
    );
  });

  test('archivaci nejprve potvrdí a při odmítnutí zachová původní stav', async () => {
    const { createAdminApp } = await import('../src/admin');
    adminMarkup();
    const { calls, request } = api();
    const confirmArchive = vi.fn(() => false);
    const app = createAdminApp(document, request, confirmArchive);
    await app.load();
    const status =
      form('toulky-krajinou').querySelector<HTMLSelectElement>('[name="status"]')!;
    status.value = 'archived';
    status.dispatchEvent(new Event('change', { bubbles: true }));
    expect(confirmArchive).toHaveBeenCalledOnce();
    expect(status.value).toBe('draft');

    confirmArchive.mockReturnValue(true);
    status.value = 'archived';
    status.dispatchEvent(new Event('change', { bubbles: true }));
    form('toulky-krajinou')
      .querySelector<HTMLButtonElement>('[type="submit"]')!
      .click();
    await app.whenIdle();

    const save = calls.find((call) => call.url.endsWith('/toulky-krajinou'));
    expect(JSON.parse(String(save?.init?.body)).status).toBe('archived');
  });

  test('neúplnou publikovanou galerii zastaví českou validací před uložením', async () => {
    const { createAdminApp } = await import('../src/admin');
    adminMarkup();
    const incomplete = structuredClone(catalog);
    incomplete[0].coverFilename = null;
    const calls: RecordedRequest[] = [];
    const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return Response.json({ galleries: incomplete });
    });
    const app = createAdminApp(
      document,
      request,
      vi.fn(() => true),
    );
    await app.load();
    const galleryForm = form('toulky-krajinou');
    const status = galleryForm.querySelector<HTMLSelectElement>('[name="status"]')!;
    status.value = 'published';
    status.dispatchEvent(new Event('change', { bubbles: true }));
    galleryForm.querySelector<HTMLButtonElement>('[type="submit"]')!.click();
    await app.whenIdle();

    expect(calls.filter((call) => call.init?.method === 'PUT')).toHaveLength(0);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      'Publikovaná galerie musí mít vybraný náhled',
    );
  });

  test('chybu uložení oznámí česky a zachová formulář', async () => {
    const { createAdminApp } = await import('../src/admin');
    adminMarkup();
    const { request } = api({ saveStatus: 400 });
    const app = createAdminApp(
      document,
      request,
      vi.fn(() => true),
    );
    await app.load();
    form('toulky-krajinou')
      .querySelector<HTMLButtonElement>('[type="submit"]')!
      .click();
    await app.whenIdle();

    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      'Uložení se nezdařilo: Server odmítl změnu.',
    );
    expect(form('toulky-krajinou')).toBeTruthy();
  });
});
