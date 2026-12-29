// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { SITE_TEXTS } from '../functions/_lib/site-texts';
import { createAdminApp } from '../src/admin';
import { fitInside } from '../src/admin-images';
import type { AdminGallery, AdminPhoto, AdminText } from '../src/admin-types';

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
let heroPhotoId: string | null;
let texts: Record<string, AdminText>;
let calls: Call[];
let failure: { url: string; status: number; error: string } | null;
let confirmed: boolean;
let questions: string[];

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
    return Response.json({ login: 'karasekpetr', heroPhotoId, texts, galleries });
  }
  if (url === '/api/admin/hero') {
    heroPhotoId = body.photoId;
    return Response.json({ heroPhotoId });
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
const tiles = () =>
  [...document.querySelectorAll<HTMLElement>('[data-photo]')].map(
    (tile) => tile.dataset.photo,
  );
const selected = () =>
  [...document.querySelectorAll<HTMLElement>('[data-photo].is-selected')].map(
    (tile) => tile.dataset.photo,
  );
const saves = () => calls.filter((call) => call.method === 'PUT');
const last = () => calls.at(-1)!;

function type(selector: string, value: string): void {
  const input = query<HTMLInputElement>(selector);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function press(selector: string, key: string, options: KeyboardEventInit = {}): void {
  query(selector).dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }),
  );
}

function clickPhoto(id: string, options: MouseEventInit = {}): void {
  query(`[data-photo="${id}"] [data-handle]`).dispatchEvent(
    new MouseEvent('click', { bubbles: true, ...options }),
  );
}

/** Zapíše stav ukazatele při každém kroku přípravy fotografie. */
let onPrepare: () => void;

async function start(hash = '') {
  window.location.hash = hash;
  document.body.innerHTML = `
    <div data-admin-account></div>
    <main data-admin-page>
      <div data-admin-status></div>
      <div data-admin-content></div>
    </main>`;
  const app = createAdminApp(query('[data-admin-page]'), {
    request,
    confirm: async (message) => {
      questions.push(message);
      return confirmed;
    },
    prepare: async (file) => {
      onPrepare();
      if ((file as File).name.endsWith('.heic')) {
        throw new Error('nepodporovaný formát');
      }
      return {
        full: new Blob(['f'], { type: 'image/webp' }),
        thumb: new Blob(['t'], { type: 'image/webp' }),
        original: (file as File).name.startsWith('mala')
          ? { width: 625, height: 350 }
          : { width: 6000, height: 4000 },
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

/** Aplikace žije stejně dlouho jako stránka, mezi testy se proto odpojuje ručně. */
let listeners: Array<Parameters<typeof window.addEventListener>>;

beforeEach(() => {
  listeners = [];
  const add = window.addEventListener.bind(window);
  vi.spyOn(window, 'addEventListener').mockImplementation(
    (...parameters: Parameters<typeof window.addEventListener>) => {
      listeners.push(parameters);
      add(...parameters);
    },
  );
  calls = [];
  questions = [];
  failure = null;
  confirmed = true;
  heroPhotoId = null;
  texts = Object.fromEntries(
    Object.entries(SITE_TEXTS).map(([key, { original, max }]) => [
      key,
      { value: original, original, max },
    ]),
  );
  onPrepare = () => undefined;
  galleries = [
    {
      folderKey: 'hory',
      title: 'Hory',
      introduction: 'Úvod',
      status: 'published',
      coverPhotoId: 'a',
      photos: [photo('a'), photo('b'), photo('c'), photo('d')],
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
  // jsdom neumí modální dialogy.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (value = '') {
    this.open = false;
    this.returnValue = value;
    this.dispatchEvent(new Event('close'));
  };
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const [type, listener, options] of listeners) {
    window.removeEventListener(type, listener, options);
  }
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/');
});

describe('přihlášení a přehled', () => {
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

  test('změní pořadí galerií, a když uložení selže, vrátí ho', async () => {
    const app = await start();
    const order = () =>
      [...document.querySelectorAll<HTMLElement>('[data-gallery]')].map(
        (item) => item.dataset.gallery,
      );
    press('[data-gallery="hory"] [data-handle]', 'ArrowRight', { shiftKey: true });
    await app.whenIdle();
    expect(last().body).toEqual({ folderKeys: ['voda', 'hory'] });
    expect(order()).toEqual(['voda', 'hory']);

    failure = { url: 'order', status: 502, error: 'Nejde to.' };
    press('[data-gallery="hory"] [data-handle]', 'ArrowLeft', { shiftKey: true });
    await app.whenIdle();
    expect(order()).toEqual(['voda', 'hory']);
    expect(status()).toContain('Nejde to.');
  });

  test('názvy vkládá jako text, ne jako HTML', async () => {
    galleries[0].title = '<img src=x onerror=alert(1)>';
    await start();
    expect(document.querySelector('[data-gallery="hory"] h2 img')).toBeNull();
    expect(query('[data-gallery="hory"] h2').textContent).toBe(galleries[0].title);
  });
});

describe('automatické ukládání', () => {
  test('uloží texty samo chvíli po dopsání, jedním požadavkem', async () => {
    vi.useFakeTimers();
    await start('galerie=hory');
    type('[name="title"]', 'Velké');
    type('[name="title"]', 'Velké hory');
    type('[data-photo="b"] [data-caption]', 'Ráno');
    await vi.advanceTimersByTimeAsync(700);
    expect(saves()).toHaveLength(0);
    expect(query('[data-save-state]').textContent).toContain('Ukládám');

    await vi.advanceTimersByTimeAsync(200);

    expect(saves()).toHaveLength(1);
    expect(last().body).toMatchObject({
      title: 'Velké hory',
      introduction: 'Úvod',
      status: 'published',
      coverPhotoId: 'a',
      photos: [{ id: 'a' }, { id: 'b', caption: 'Ráno' }, { id: 'c' }, { id: 'd' }],
    });
    expect(query('[data-save-state]').textContent).toContain('Uloženo');
  });

  test('úvodní fotku uloží hned a nahrání dalších fotek ji nezmění', async () => {
    const app = await start('galerie=hory');
    query('[data-photo="c"] [data-cover]').click();
    await choose(app, ['1.jpg', '2.jpg']);

    expect(galleries[0].coverPhotoId).toBe('c');
    expect(saves()[0].body).toMatchObject({ coverPhotoId: 'c' });
    expect(
      [...document.querySelectorAll<HTMLElement>('.is-cover')].map(
        (t) => t.dataset.photo,
      ),
    ).toEqual(['c']);
    expect(tiles()).toHaveLength(6);
  });

  test('bez názvu neukládá a po opuštění pole vrátí poslední uložený', async () => {
    const app = await start('galerie=hory');
    type('[name="title"]', ' ');
    await app.whenIdle();
    expect(saves()).toHaveLength(0);

    query('[name="title"]').dispatchEvent(new Event('blur'));
    await app.whenIdle();
    expect(last().body).toMatchObject({ title: 'Hory' });
  });

  test('po selhání nechá úpravy na stránce a nabídne nový pokus', async () => {
    const app = await start('galerie=hory');
    failure = { url: 'galleries/hory', status: 401, error: 'Přihlášení vypršelo.' };
    type('[name="title"]', 'Rozepsaný');
    await app.whenIdle();

    expect(status()).toContain('Přihlášení vypršelo.');
    expect(query<HTMLAnchorElement>('[data-admin-status] a').target).toBe('_blank');
    expect(query<HTMLInputElement>('[name="title"]').value).toBe('Rozepsaný');

    failure = null;
    query('[data-save-state]').click();
    await app.whenIdle();
    expect(galleries[0].title).toBe('Rozepsaný');
    expect(query('[data-save-state]').textContent).toContain('Uloženo');
  });

  test('odchod na přehled rozepsané změny uloží', async () => {
    const app = await start('galerie=hory');
    type('[name="introduction"]', 'Nový úvod');
    query('[data-back]').click();
    expect(document.querySelectorAll('[data-gallery]')).toHaveLength(2);
    await app.whenIdle();
    expect(galleries[0].introduction).toBe('Nový úvod');
  });

  test('publikuje a skryje galerii, prázdnou publikovat nejde', async () => {
    const app = await start('galerie=hory');
    query('[data-unpublish]').click();
    await app.whenIdle();
    expect(galleries[0].status).toBe('draft');
    query('[data-publish]').click();
    await app.whenIdle();
    expect(galleries[0].status).toBe('published');
    expect(status()).toContain('Galerie je na webu.');

    await start('galerie=voda');
    expect(query<HTMLButtonElement>('[data-publish]').disabled).toBe(true);
  });
});

describe('výběr a řazení fotek', () => {
  test('klik fotku označí, další klik výběr zruší', async () => {
    await start('galerie=hory');
    expect(query('[data-selection-bar]').hidden).toBe(true);
    clickPhoto('b');
    expect(selected()).toEqual(['b']);
    expect(query('[data-photo="b"] [data-handle]').getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(query('[data-selection-bar]').textContent).toContain('Vybráno: 1');
    clickPhoto('b');
    expect(selected()).toEqual([]);
    expect(query('[data-selection-bar]').hidden).toBe(true);
    expect(calls).toHaveLength(1);
  });

  test('Shift vybere rozsah, Ctrl+A vše a Escape výběr zruší', async () => {
    await start('galerie=hory');
    clickPhoto('b');
    clickPhoto('d', { shiftKey: true });
    expect(selected()).toEqual(['b', 'c', 'd']);
    press('[data-photo="b"] [data-handle]', 'a', { ctrlKey: true });
    expect(selected()).toEqual(['a', 'b', 'c', 'd']);
    press('[data-photo="b"] [data-handle]', 'Escape');
    expect(selected()).toEqual([]);
  });

  test('klávesy při psaní popisku fotky nevybírají ani nemažou', async () => {
    await start('galerie=hory');
    clickPhoto('a');
    press('[data-photo="b"] [data-caption]', 'Delete');
    press('[data-photo="b"] [data-caption]', 'a', { ctrlKey: true });
    expect(selected()).toEqual(['a']);
    expect(questions).toEqual([]);
  });

  test('jednu vybranou fotku nastaví jako úvodní', async () => {
    const app = await start('galerie=hory');
    clickPhoto('d');
    query('[data-set-cover]').click();
    await app.whenIdle();
    expect(galleries[0].coverPhotoId).toBe('d');
  });

  test('Shift a šipka posune fotku a pořadí uloží', async () => {
    const app = await start('galerie=hory');
    press('[data-photo="a"] [data-handle]', 'ArrowRight', { shiftKey: true });
    press('[data-photo="a"] [data-handle]', 'ArrowRight', { shiftKey: true });
    await app.whenIdle();
    expect(tiles()).toEqual(['b', 'c', 'a', 'd']);
    expect(galleries[0].photos.map((item) => item.id)).toEqual(['b', 'c', 'a', 'd']);
    expect(document.activeElement).toBe(query('[data-photo="a"] [data-handle]'));
  });

  test('smaže vybrané fotky až po potvrzení', async () => {
    const app = await start('galerie=hory');
    clickPhoto('a');
    clickPhoto('c');
    confirmed = false;
    query('[data-delete-photos]').click();
    await app.whenIdle();
    expect(calls).toHaveLength(1);
    expect(selected()).toEqual(['a', 'c']);

    confirmed = true;
    press('[data-photo="b"] [data-handle]', 'Delete');
    await vi.waitFor(() => expect(tiles()).toEqual(['b', 'd']));
    expect(last()).toMatchObject({ method: 'DELETE', body: { ids: ['a', 'c'] } });
    expect(questions).toEqual([
      'Opravdu smazat: 2 fotografie?',
      'Opravdu smazat: 2 fotografie?',
    ]);
  });

  test('smaže galerii až po potvrzení a vrátí se na přehled', async () => {
    await start('galerie=hory');
    query('[data-delete-gallery]').click();
    await vi.waitFor(() =>
      expect(document.querySelectorAll('[data-gallery]')).toHaveLength(1),
    );
    expect(calls.at(-1)).toMatchObject({
      method: 'DELETE',
      url: '/api/admin/galleries/hory',
    });
  });
});

describe('fotka v záhlaví webu', () => {
  const heroes = () =>
    [...document.querySelectorAll<HTMLElement>('[data-photo].is-hero')].map(
      (tile) => tile.dataset.photo,
    );

  test('vybere se na dlaždici, v liště i v popisu a stejně se zruší', async () => {
    const app = await start('galerie=hory');
    expect(heroes()).toEqual([]);
    query('[data-photo="b"] [data-hero]').click();
    await app.whenIdle();
    expect(last()).toMatchObject({ url: '/api/admin/hero', body: { photoId: 'b' } });
    expect(heroes()).toEqual(['b']);
    expect(status()).toContain('Fotka je v záhlaví webu.');
    // Úvodní fotka galerie je na výběru nezávislá.
    expect(galleries[0].coverPhotoId).toBe('a');

    clickPhoto('c');
    query('[data-set-hero]').click();
    await app.whenIdle();
    expect(heroes()).toEqual(['c']);
    expect(query('[data-set-hero]').textContent).toBe('Zrušit ze záhlaví webu');

    query('[data-photo="c"] [data-detail]').click();
    query('dialog [data-hero]').click();
    await app.whenIdle();
    expect(heroPhotoId).toBeNull();
    expect(heroes()).toEqual([]);
    expect(query('dialog [data-hero]').textContent).toBe('Použít v záhlaví webu');
    expect(status()).toContain('zase úvodní fotka první galerie');
  });

  test('když uložení selže, vrátí předchozí výběr', async () => {
    heroPhotoId = 'a';
    const app = await start('galerie=hory');
    failure = { url: '/admin/hero', status: 500, error: 'Databáze neodpovídá.' };
    query('[data-photo="b"] [data-hero]').click();
    expect(heroes()).toEqual(['b']);
    await app.whenIdle();
    expect(heroes()).toEqual(['a']);
    expect(status()).toContain('Databáze neodpovídá.');
  });

  test('přehled ukáže, která fotka v záhlaví je, a výběr umí zrušit', async () => {
    const summary = () => query('[data-hero-summary]');
    const image = () => summary().querySelector('img')!.getAttribute('src');
    heroPhotoId = 'c';
    const app = await start();
    expect(summary().textContent).toContain('Vybraná fotka z galerie „Hory“.');
    expect(image()).toContain('/c-nahled');

    query('[data-reset-hero]').click();
    await app.whenIdle();
    expect(heroPhotoId).toBeNull();
    expect(summary().textContent).toContain('úvodní fotka první galerie');
    expect(image()).toContain('/a-nahled');
  });

  test('u fotky, kterou web ještě neukazuje, vysvětlí proč', async () => {
    galleries[1].photos = [photo('v')];
    const app = await start('galerie=voda');
    query('[data-photo="v"] [data-hero]').click();
    await app.whenIdle();
    expect(status()).toContain('až galerii publikujete');

    window.location.hash = '';
    window.dispatchEvent(new Event('hashchange'));
    const summary = query('[data-hero-summary]');
    expect(summary.textContent).toContain('„Voda“, která není na webu');
    expect(summary.querySelector('img')!.getAttribute('src')).toContain('/a-nahled');
  });

  test('po smazání vybrané fotky přehled zase ukazuje výchozí', async () => {
    heroPhotoId = 'b';
    const app = await start('galerie=hory');
    clickPhoto('b');
    query('[data-delete-photos]').click();
    await app.whenIdle();
    window.location.hash = '';
    window.dispatchEvent(new Event('hashchange'));
    expect(query('[data-hero-summary]').textContent).toContain(
      'úvodní fotka první galerie',
    );
  });
});

describe('texty stránek', () => {
  test('z přehledu se otevřou všechny texty i s limity a zpátky vede tlačítko', async () => {
    texts['about-lead'].value = 'Upravený úvod.';
    await start();
    query('[data-texts]').click();
    expect(window.location.hash).toBe('#texty=uvod');
    const fields = [
      ...document.querySelectorAll<HTMLInputElement>('.admin-texts [name]'),
    ];
    expect(fields.map((item) => item.name).sort()).toEqual(Object.keys(texts).sort());
    expect(fields.every((item) => item.maxLength === texts[item.name].max)).toBe(true);
    expect(query<HTMLTextAreaElement>('[name="about-lead"]').value).toBe(
      'Upravený úvod.',
    );
    query('[data-back]').click();
    query('.admin-overview');
  });

  test('texty jsou v přehledu nad galeriemi a ukazují současné znění', async () => {
    const app = await start();
    expect(
      [...document.querySelectorAll('.admin-overview h1')].map(
        (item) => item.textContent,
      ),
    ).toEqual(['Texty', 'Galerie']);
    const card = (page: string) => query(`.admin-page-card[data-page="${page}"]`);
    expect(card('uvod').textContent).toContain('Světlo.');

    card('o-mne').querySelector<HTMLElement>('[data-texts]')!.click();
    expect(window.location.hash).toBe('#texty=o-mne');
    type('[name="about-title-1"]', 'Hledám.');
    query('[data-back]').click();
    await app.whenIdle();
    expect(card('o-mne').textContent).toContain('Hledám.');
    expect(card('o-mne').textContent).toContain(SITE_TEXTS['about-lead'].original);
  });

  test('přehled bez galerií nabídne texty i založení galerie', async () => {
    galleries = [];
    await start();
    expect(query('[data-hero-summary]').querySelector('img')).toBeNull();
    expect(query('[data-hero-summary]').textContent).toContain('až bude na webu');
    expect(document.querySelectorAll('[data-texts]')).toHaveLength(2);
    query('[data-create-gallery]');
  });

  test('uloží jen změněné texty, a to jedním požadavkem', async () => {
    const app = await start('#texty');
    type('[name="home-title-1"]', 'Ticho.');
    type('[name="about-body"]', 'Nový text.');
    expect(query('[data-save-state]').textContent).toBe('Ukládám…');
    await app.whenIdle();
    expect(saves()).toEqual([
      {
        method: 'PUT',
        url: '/api/admin/texts',
        body: { texts: { 'home-title-1': 'Ticho.', 'about-body': 'Nový text.' } },
      },
    ]);
    expect(query('[data-save-state]').textContent).toBe('Uloženo');
  });

  test('vymazané pole po opuštění ukáže původní text', async () => {
    texts['home-title-1'].value = 'Ticho.';
    const app = await start('#texty');
    type('[name="home-title-1"]', '');
    query('[name="home-title-1"]').dispatchEvent(new Event('blur'));
    await app.whenIdle();
    expect(query<HTMLInputElement>('[name="home-title-1"]').value).toBe('Světlo.');
    expect(last().body).toEqual({ texts: { 'home-title-1': 'Světlo.' } });
  });

  test('po selhání nic neztratí a novější znění má přednost', async () => {
    const app = await start('#texty');
    failure = { url: 'texts', status: 500, error: 'Databáze neodpovídá.' };
    type('[name="about-lead"]', 'První.');
    type('[name="home-lead"]', 'Věta.');
    await app.whenIdle().catch(() => undefined);
    expect(status()).toContain('Databáze neodpovídá.');
    expect(query('[data-save-state]').textContent).toContain('Neuloženo');
    failure = null;
    type('[name="about-lead"]', 'Druhé.');
    await app.whenIdle();
    expect(last().body).toEqual({
      texts: { 'about-lead': 'Druhé.', 'home-lead': 'Věta.' },
    });
  });

  test('odchod rozepsané texty uloží a náhled otevře až uloženou stránku', async () => {
    const app = await start('#texty');
    type('[name="about-title-1"]', 'Hledám.');
    query('[data-preview="/about"]').click();
    await vi.waitFor(() => query('iframe'));
    expect(last().url).toBe('/api/admin/texts');
    expect(query<HTMLIFrameElement>('iframe').getAttribute('src')).toBe('/about');
    query('dialog [data-close]').click();
    type('[name="about-title-1"]', 'Vidím.');
    query('[data-back]').click();
    await app.whenIdle();
    expect(last().body).toEqual({ texts: { 'about-title-1': 'Vidím.' } });
  });
});

describe('popis a náhled', () => {
  test('v detailu lze popsat jednu fotku za druhou', async () => {
    const app = await start('galerie=hory');
    query('[data-photo="a"] [data-detail]').click();
    type('[data-detail="caption"]', 'První');
    query('dialog [data-next]').click();
    type('[data-detail="alt"]', 'Druhá\nna dva řádky');
    query('dialog [data-close]').click();
    await app.whenIdle();

    expect(document.querySelector('dialog')).toBeNull();
    expect(galleries[0].photos[0].caption).toBe('První');
    expect(galleries[0].photos[1].alt).toBe('Druhá na dva řádky');
    expect(query<HTMLInputElement>('[data-photo="a"] [data-caption]').value).toBe(
      'První',
    );
  });

  test('náhled nejdřív uloží změny a otevře skutečnou stránku galerie', async () => {
    await start('galerie=hory');
    type('[name="title"]', 'Hory 2');
    query('[data-preview]').click();
    await vi.waitFor(() => query('dialog iframe'));
    expect(galleries[0].title).toBe('Hory 2');
    expect(query('dialog iframe').getAttribute('src')).toBe(
      '/gallery?slug=hory&nahled=1',
    );
  });
});

describe('nahrávání', () => {
  test('nahraje fotky jedním zápisem a rozepsané texty zachová', async () => {
    const app = await start('galerie=hory');
    type('[name="title"]', 'Rozepsaný název');
    await choose(app, ['1.jpg', 'telefon.heic', '2.jpg']);

    expect(calls.filter((call) => call.url === '/api/admin/uploads')).toHaveLength(4);
    const commits = calls.filter((call) => call.url.endsWith('/photos'));
    expect(commits).toHaveLength(1);
    expect(commits[0].body).toMatchObject({
      photos: [{ name: '1.jpg' }, { name: '2.jpg' }],
    });
    expect(tiles()).toEqual(['a', 'b', 'c', 'd', 'nova-1', 'nova-2']);
    expect(query<HTMLInputElement>('[name="title"]').value).toBe('Rozepsaný název');
    expect(query<HTMLImageElement>('[data-photo="nova-1"] img').src).toBe(
      'blob:nahled',
    );
    expect(status()).toContain('Přidáno: 2 fotografie');
    expect(status()).toContain('telefon.heic (nepodporovaný formát)');
    expect(document.querySelector('[data-incoming]')).toBeNull();
  });

  test('ukazuje točítko, rostoucí průběh a zástupce nahrávaných fotek', async () => {
    const seen: Array<{
      text: string;
      value: number;
      spinner: Element;
      tiles: number;
    }> = [];
    onPrepare = () =>
      seen.push({
        text: query('[data-progress-text]').textContent!,
        value: query<HTMLProgressElement>('progress').value,
        spinner: query('[data-admin-status] .admin-spinner'),
        tiles: document.querySelectorAll('[data-incoming]').length,
      });
    const app = await start('galerie=hory');
    await choose(app, ['1.jpg', 'telefon.heic', '3.jpg']);

    expect(seen.map(({ text }) => text)).toEqual([
      'Zmenšuji 1 z 3: 1.jpg',
      'Zmenšuji 2 z 3: telefon.heic',
      'Zmenšuji 3 z 3: 3.jpg',
    ]);
    expect(seen.map(({ value }) => value)).toEqual([0, 2 / 7, 4 / 7]);
    expect(seen.map((step) => step.tiles)).toEqual([3, 3, 2]);
    // Stejný prvek po celou dobu, jinak by se animace trhala.
    expect(new Set(seen.map(({ spinner }) => spinner)).size).toBe(1);
    expect(document.querySelector('[data-admin-status] progress')).toBeNull();
  });

  test('na fotky, které už v galerii jsou, se zeptá a umí je přeskočit', async () => {
    const app = await start('galerie=hory');
    confirmed = false;
    await choose(app, ['a.jpg', 'nova.jpg', 'b.jpg']);
    expect(questions).toEqual([
      'Fotky se stejným názvem už v galerii jsou (2). Chcete je nahrát znovu?',
    ]);
    expect(calls.find((call) => call.url.endsWith('/photos'))!.body).toMatchObject({
      photos: [{ name: 'nova.jpg' }],
    });
  });

  test('upozorní na fotky s nízkým rozlišením', async () => {
    const app = await start('galerie=hory');
    await choose(app, ['velka.jpg', 'mala.jpg']);
    expect(status()).toContain('Přidáno: 2 fotografie');
    expect(status()).toContain('Nízké rozlišení');
    expect(status()).toContain('mala.jpg (625 × 350)');
    expect(status()).not.toContain('velka.jpg');
  });

  test('nahrávání doběhne i po odchodu z galerie', async () => {
    const app = await start('galerie=hory');
    onPrepare = () => query('[data-back]')?.click();
    await choose(app, ['1.jpg']);
    expect(document.querySelectorAll('[data-gallery]')).toHaveLength(2);
    expect(query('[data-gallery="hory"]').textContent).toContain('5 fotografií');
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
});

test('zmenšení zachová poměr stran a malé fotografie nezvětší', () => {
  expect(fitInside(6000, 4000, 2560)).toEqual({ width: 2560, height: 1707 });
  expect(fitInside(3000, 6000, 1280)).toEqual({ width: 640, height: 1280 });
  expect(fitInside(800, 600, 2560)).toEqual({ width: 800, height: 600 });
});
