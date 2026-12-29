// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { createAdminApp } from '../src/admin';
import { fitInside } from '../src/admin-images';
import type { AdminGallery, AdminPhoto } from '../src/admin-types';

function photo(id: string, change: Partial<AdminPhoto> = {}): AdminPhoto {
  return {
    id,
    name: `${id}.jpg`,
    thumbUrl: `https://photos.example/${id}-nahled.webp`,
    width: 1200,
    height: 800,
    alt: '',
    caption: '',
    ready: true,
    ...change,
  };
}

interface Call {
  method: string;
  url: string;
  body: unknown;
}

let galleries: AdminGallery[];
let calls: Call[];
let failure: { url: string; status: number; error: string } | null;
let confirmed: boolean;

/** Server v paměti se stejným chováním jako API. */
async function request(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const url = String(input);
  const method = init?.method ?? 'GET';
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body;
  calls.push({ method, url, body });
  if (failure && url.includes(failure.url)) {
    return Response.json({ error: failure.error }, { status: failure.status });
  }
  const key = url.match(/galleries\/([^/]+)/)?.[1];
  const gallery = galleries.find((candidate) => candidate.folderKey === key);
  if (url === '/api/admin/catalog') {
    return Response.json({ login: 'karasekpetr', galleries });
  }
  if (url === '/api/admin/galleries') {
    const created: AdminGallery = {
      folderKey: 'nova',
      title: body.title,
      introduction: '',
      status: 'draft',
      coverPhotoId: null,
      photos: [],
    };
    galleries.push(created);
    return Response.json({ gallery: created });
  }
  if (url === '/api/admin/uploads') {
    return Response.json({ sha: 'a', width: 1, height: 1, mimeType: 'image/webp' });
  }
  if (url === '/api/admin/pending') return Response.json({ ready: ['nova-1'] });
  if (gallery && url.endsWith('/photos')) {
    if (method === 'POST') {
      body.photos.forEach((item: { name: string }, index: number) =>
        gallery.photos.push(
          photo(`nova-${index + 1}`, { name: item.name, ready: false }),
        ),
      );
      gallery.coverPhotoId ??= gallery.photos[0].id;
    } else {
      gallery.photos = gallery.photos.filter((item) => !body.ids.includes(item.id));
    }
    return Response.json({ gallery });
  }
  if (gallery && method === 'PUT') {
    const photos = body.photos.map((item: AdminPhoto) => ({
      ...gallery.photos.find((candidate) => candidate.id === item.id)!,
      ...item,
    }));
    Object.assign(gallery, body, { photos });
    return Response.json({ gallery });
  }
  return Response.json({ ok: true });
}

const query = <T extends HTMLElement>(selector: string): T => {
  const result = document.querySelector<T>(selector);
  if (!result) throw new Error(`Chybí prvek ${selector}`);
  return result;
};
const status = () => query('[data-admin-status]').textContent;
const cards = () =>
  [...document.querySelectorAll<HTMLElement>('[data-photo]')].map(
    (card) => card.dataset.photo,
  );
const last = () => calls.at(-1)!;

function type(selector: string, value: string): void {
  const input = query<HTMLInputElement>(selector);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Zapíše stav ukazatele při každém kroku přípravy fotografie. */
let onPrepare: () => void;

async function start(hash = '') {
  window.location.hash = hash;
  document.body.innerHTML = `
    <main data-admin-page>
      <div data-admin-status></div>
      <div data-admin-content></div>
    </main>`;
  const app = createAdminApp(query('[data-admin-page]'), {
    request,
    confirm: () => confirmed,
    prepare: async (file) => {
      onPrepare();
      if ((file as File).name.endsWith('.heic'))
        throw new Error('nepodporovaný formát');
      return {
        full: new Blob(['f'], { type: 'image/webp' }),
        thumb: new Blob(['t'], { type: 'image/webp' }),
      };
    },
  });
  await app.load();
  return app;
}

async function choose(
  app: { whenIdle(): Promise<void> },
  names: string[],
): Promise<void> {
  const input = query<HTMLInputElement>('[data-upload]');
  Object.defineProperty(input, 'files', {
    configurable: true,
    value: names.map((name) => new File(['x'], name)),
  });
  input.dispatchEvent(new Event('change'));
  await app.whenIdle();
}

beforeEach(() => {
  calls = [];
  failure = null;
  confirmed = true;
  onPrepare = () => undefined;
  galleries = [
    {
      folderKey: 'hory',
      title: 'Hory',
      introduction: 'Úvod',
      status: 'published',
      coverPhotoId: 'a',
      photos: [photo('a'), photo('b'), photo('c')],
    },
    {
      folderKey: 'voda',
      title: 'Voda',
      introduction: '',
      status: 'draft',
      coverPhotoId: null,
      photos: [],
    },
  ];
  URL.createObjectURL = () => 'blob:nahled';
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/');
});

describe('administrace galerií', () => {
  test('výchozí požadavek nevolá nativní fetch jako metodu jiného objektu', async () => {
    vi.stubGlobal('fetch', async function (this: unknown, input: string) {
      if (this !== undefined && this !== globalThis) {
        throw new TypeError(
          "Failed to execute 'fetch' on 'Window': Illegal invocation",
        );
      }
      return request(input);
    });
    document.body.innerHTML =
      '<main data-admin-page><p data-admin-status></p><div data-admin-content></div></main>';

    await createAdminApp(query('[data-admin-page]')).load();

    expect(document.querySelectorAll('[data-gallery]')).toHaveLength(2);
  });

  test('bez přihlášení nabídne GitHub a vysvětlí odmítnutí', async () => {
    failure = { url: 'catalog', status: 401, error: 'Nejste přihlášeni.' };
    window.history.replaceState(null, '', '/admin?chyba=pristup');
    await start();
    expect(query<HTMLAnchorElement>('.admin-login a').getAttribute('href')).toBe(
      '/api/auth/login',
    );
    expect(status()).toContain('nemá do administrace přístup');
  });

  test('chybu načtení odliší od chybějícího přihlášení', async () => {
    failure = { url: 'catalog', status: 500, error: 'Nastala chyba.' };
    await start();
    expect(status()).toContain('Administraci se nepodařilo načíst. Nastala chyba.');
    expect(document.querySelector('.admin-login')).toBeNull();
  });

  test('založí galerii a rovnou ji otevře', async () => {
    const app = await start();
    query<HTMLInputElement>('[name="newTitle"]').value = 'Nová';
    query<HTMLFormElement>('[data-create-gallery]').requestSubmit();
    await app.whenIdle();

    expect(last()).toMatchObject({ method: 'POST', body: { title: 'Nová' } });
    expect(query<HTMLInputElement>('[name="title"]').value).toBe('Nová');
    expect(window.location.hash).toBe('#galerie=nova');
  });

  test('přesune galerii, a když uložení selže, pořadí vrátí', async () => {
    const app = await start();
    const order = () =>
      [...document.querySelectorAll<HTMLElement>('[data-gallery]')].map(
        (row) => row.dataset.gallery,
      );
    query('[data-gallery="hory"] [data-move="down"]').click();
    await app.whenIdle();
    expect(last().body).toEqual({ folderKeys: ['voda', 'hory'] });
    expect(order()).toEqual(['voda', 'hory']);

    failure = { url: 'order', status: 502, error: 'Nejde to.' };
    query('[data-gallery="hory"] [data-move="up"]').click();
    await app.whenIdle();
    expect(order()).toEqual(['voda', 'hory']);
    expect(status()).toBe('Nejde to.');
  });

  test('uloží texty, náhled, stav i nové pořadí fotografií', async () => {
    const app = await start('galerie=hory');
    expect(query<HTMLButtonElement>('[data-save]').disabled).toBe(true);

    type('[name="title"]', 'Velké hory');
    type('[data-photo="b"] [data-caption]', 'Ráno');
    query<HTMLInputElement>('[data-photo="c"] [name="cover"]').click();
    query('[data-photo="c"] [data-move="up"]').click();
    expect(cards()).toEqual(['a', 'c', 'b']);
    query('[data-save]').click();
    await app.whenIdle();

    expect(last()).toEqual({
      method: 'PUT',
      url: '/api/admin/galleries/hory',
      body: {
        title: 'Velké hory',
        introduction: 'Úvod',
        status: 'published',
        coverPhotoId: 'c',
        photos: [
          { id: 'a', alt: '', caption: '' },
          { id: 'c', alt: '', caption: '' },
          { id: 'b', alt: '', caption: 'Ráno' },
        ],
      },
    });
    expect(status()).toContain('vidět na webu');
    expect(query<HTMLButtonElement>('[data-save]').disabled).toBe(true);
  });

  test('nahraje fotografie jedním zápisem a rozepsané texty zachová', async () => {
    const app = await start('galerie=hory');
    type('[name="title"]', 'Rozepsaný název');

    await choose(app, ['1.jpg', 'telefon.heic', '2.jpg']);

    expect(calls.filter((call) => call.url === '/api/admin/uploads')).toHaveLength(4);
    const commits = calls.filter((call) => call.url.endsWith('/photos'));
    expect(commits).toHaveLength(1);
    expect(commits[0].body).toMatchObject({
      photos: [{ name: '1.jpg' }, { name: '2.jpg' }],
    });
    expect(cards()).toEqual(['a', 'b', 'c', 'nova-1', 'nova-2']);
    expect(query<HTMLInputElement>('[name="title"]').value).toBe('Rozepsaný název');
    expect(query<HTMLImageElement>('[data-photo="nova-1"] img').src).toBe(
      'blob:nahled',
    );
    expect(status()).toContain('Přidáno: 2 fotografie');
    expect(status()).toContain('telefon.heic (nepodporovaný formát)');
  });

  test('při nahrávání ukazuje točítko a rostoucí průběh', async () => {
    const seen: Array<{ text: string; value: number; spinner: Element }> = [];
    onPrepare = () =>
      seen.push({
        text: query('[data-progress-text]').textContent!,
        value: query<HTMLProgressElement>('progress').value,
        spinner: query('.admin-status .admin-spinner'),
      });
    const app = await start('galerie=hory');

    await choose(app, ['1.jpg', 'telefon.heic', '3.jpg']);

    expect(seen.map(({ text }) => text)).toEqual([
      'Zmenšuji 1 z 3: 1.jpg',
      'Zmenšuji 2 z 3: telefon.heic',
      'Zmenšuji 3 z 3: 3.jpg',
    ]);
    expect(seen.map(({ value }) => value)).toEqual([0, 2 / 7, 4 / 7]);
    // Stejný prvek po celou dobu, jinak by se animace trhala.
    expect(new Set(seen.map(({ spinner }) => spinner)).size).toBe(1);
    expect(document.querySelector('[data-admin-status] progress')).toBeNull();
  });

  test('sleduje nasazení nahraných fotek, aniž by přerušila psaní', async () => {
    vi.useFakeTimers();
    galleries[0].photos.push(photo('nova-1', { ready: false }));
    await start('galerie=hory');
    expect(query('[data-pending-notice]').hidden).toBe(false);
    const title = query<HTMLInputElement>('[name="title"]');
    title.focus();

    await vi.advanceTimersByTimeAsync(10_000);

    expect(query('[data-pending-notice]').hidden).toBe(true);
    expect(query<HTMLImageElement>('[data-photo="nova-1"] img').src).toContain(
      'nova-1',
    );
    expect(document.activeElement).toBe(title);
    const count = calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toHaveLength(count);
  });

  test('smaže vybrané fotografie až po potvrzení', async () => {
    const app = await start('galerie=hory');
    expect(query('[data-delete-photos]').hidden).toBe(true);
    query('[data-photo="a"] [data-select]').click();
    query('[data-photo="c"] [data-select]').click();
    confirmed = false;
    const count = calls.length;
    query('[data-delete-photos]').click();
    expect(calls).toHaveLength(count);

    confirmed = true;
    query('[data-delete-photos]').click();
    await app.whenIdle();
    expect(last()).toMatchObject({ method: 'DELETE', body: { ids: ['a', 'c'] } });
    expect(cards()).toEqual(['b']);
  });

  test('smaže galerii až po potvrzení a vrátí se na přehled', async () => {
    const app = await start('galerie=hory');
    query('[data-delete-gallery]').click();
    await app.whenIdle();
    expect(last()).toMatchObject({
      method: 'DELETE',
      url: '/api/admin/galleries/hory',
    });
    expect(document.querySelectorAll('[data-gallery]')).toHaveLength(1);
  });

  test('neuložené změny nezahodí bez potvrzení', async () => {
    await start('galerie=hory');
    type('[name="title"]', 'Rozepsaný');
    confirmed = false;
    query('.back-link').click();
    expect(query<HTMLInputElement>('[name="title"]').value).toBe('Rozepsaný');
    confirmed = true;
    query('.back-link').click();
    expect(document.querySelectorAll('[data-gallery]')).toHaveLength(2);
  });

  test('po vypršení přihlášení nechá úpravy na stránce', async () => {
    const app = await start('galerie=hory');
    type('[name="title"]', 'Rozepsaný');
    failure = { url: 'galleries/hory', status: 401, error: 'Přihlášení vypršelo.' };
    query('[data-save]').click();
    await app.whenIdle();

    expect(status()).toContain('Přihlášení vypršelo.');
    expect(query<HTMLAnchorElement>('[data-admin-status] a').target).toBe('_blank');
    expect(query<HTMLInputElement>('[name="title"]').value).toBe('Rozepsaný');
    expect(query<HTMLButtonElement>('[data-save]').disabled).toBe(false);
  });

  test('názvy vkládá jako text, ne jako HTML', async () => {
    galleries[0].title = '<img src=x onerror=alert(1)>';
    await start();
    expect(document.querySelector('[data-gallery="hory"] h2 img')).toBeNull();
    expect(query('[data-gallery="hory"] h2').textContent).toBe(galleries[0].title);
  });
});

test('zmenšení zachová poměr stran a malé fotografie nezvětší', () => {
  expect(fitInside(6000, 4000, 2560)).toEqual({ width: 2560, height: 1707 });
  expect(fitInside(3000, 6000, 1280)).toEqual({ width: 640, height: 1280 });
  expect(fitInside(800, 600, 2560)).toEqual({ width: 800, height: 600 });
});
