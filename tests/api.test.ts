import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { AppEnvironment, PagesFunctionContext } from '../functions/_lib/pages';
import { onRequestGet as catalog } from '../functions/api/admin/catalog';
import { onRequestPut as saveHero } from '../functions/api/admin/hero';
import { onRequestPut as saveTexts } from '../functions/api/admin/texts';
import { onRequestPost as createGallery } from '../functions/api/admin/galleries/index';
import { onRequestPut as saveOrder } from '../functions/api/admin/galleries/order';
import {
  onRequestDelete as deleteGallery,
  onRequestPut as saveGallery,
} from '../functions/api/admin/galleries/[folderKey]/index';
import {
  onRequestDelete as deletePhotos,
  onRequestPost as addPhotos,
} from '../functions/api/admin/galleries/[folderKey]/photos';
import { onRequestGet as preview } from '../functions/api/admin/galleries/[folderKey]/preview';
import { onRequestPost as pending } from '../functions/api/admin/pending';
import { onRequestPost as upload } from '../functions/api/admin/uploads';
import { onRequestGet as callback } from '../functions/api/auth/callback';
import { onRequestGet as login } from '../functions/api/auth/login';
import { onRequestPost as logout } from '../functions/api/auth/logout';
import { SITE_TEXTS } from '../functions/_lib/site-texts';
import { onRequestGet as aboutPage } from '../functions/about';
import { onRequestGet as galleryPage } from '../functions/gallery';
import { onRequestGet as homePage } from '../functions/index';
import { onRequestGet as publicGalleries } from '../functions/api/public/galleries';
import { onRequestGet as publicGallery } from '../functions/api/public/galleries/[folderKey]';
import { FakeGitHub } from './helpers/fake-github';
import { webpBytes } from './helpers/images';
import { SqliteD1 } from './helpers/sqlite-d1';
import { writeTiff } from './helpers/tiff';

const ORIGIN = 'https://foto.example';
const PHOTOS = 'https://photos.example';

type Handler = (context: PagesFunctionContext) => Promise<Response>;
type Body = Record<string, never>;

let database: SqliteD1;
let github: FakeGitHub;
let deployed: Set<string>;
let assetRequests: Request[];
let env: AppEnvironment;
let cookie: string;

beforeEach(() => {
  database = new SqliteD1();
  github = new FakeGitHub({ 'README.md': 'x' });
  deployed = new Set();
  assetRequests = [];
  cookie = '';
  env = {
    DB: database,
    ASSETS: {
      fetch: async (request) => {
        assetRequests.push(request);
        return new Response(
          '<html><head><title>Původní</title></head><body>Stránka</body></html>',
          { headers: { 'Content-Type': 'text/html' } },
        );
      },
    },
    PHOTOS_BASE_URL: PHOTOS,
    PHOTOS_REPOSITORY: 'karasekpetr/photos',
    PHOTOS_FOLDER: '',
    ADMIN_GITHUB_IDS: '1, 317576785',
    GITHUB_CLIENT_ID: 'klient',
    GITHUB_CLIENT_SECRET: 'tajne',
  };
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    if (!input.startsWith(PHOTOS)) return github.fetch(input, init);
    return new Response(null, {
      status: deployed.has(input.slice(PHOTOS.length + 1)) ? 200 : 404,
      headers: { 'Content-Type': 'image/webp' },
    });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function call(
  handler: Handler,
  method: string,
  path: string,
  options: { body?: unknown; key?: string; headers?: Record<string, string> } = {},
): Promise<{ status: number; body: Body; response: Response }> {
  const { body, key, headers } = options;
  const waiting: Array<Promise<unknown>> = [];
  const response = await handler({
    request: new Request(`${ORIGIN}${path}`, {
      method,
      headers: { Origin: ORIGIN, Cookie: cookie, ...headers },
      ...(body === undefined
        ? {}
        : {
            body:
              body instanceof Uint8Array ? (body as BodyInit) : JSON.stringify(body),
          }),
    }),
    env,
    params: key ? { folderKey: key } : {},
    waitUntil: (promise) => void waiting.push(promise),
  });
  await Promise.all(waiting);
  const isJson = response.headers.get('Content-Type')?.includes('json');
  return {
    status: response.status,
    body: isJson ? await response.json() : {},
    response,
  };
}

function cookies(response: Response): Record<string, string> {
  return Object.fromEntries(
    response.headers.getSetCookie().map((header) => {
      const [pair] = header.split(';');
      const separator = pair.indexOf('=');
      return [pair.slice(0, separator), pair.slice(separator + 1)];
    }),
  );
}

async function signIn(token = 'ghu_admin'): Promise<Response> {
  const started = await call(login, 'GET', '/api/auth/login');
  const target = new URL(started.response.headers.get('Location')!);
  github.codes.set('kod', {
    token,
    challenge: target.searchParams.get('code_challenge')!,
  });
  const oauth = cookies(started.response)['__Host-foto-oauth'];
  cookie = `__Host-foto-oauth=${oauth}`;
  const finished = await call(
    callback,
    'GET',
    `/api/auth/callback?code=kod&state=${target.searchParams.get('state')}`,
  );
  const session = cookies(finished.response)['__Host-foto-session'];
  cookie = session ? `jina=1; __Host-foto-session=${session}` : '';
  return finished.response;
}

async function uploadPhoto(name: string) {
  const full = await call(upload, 'POST', '/api/admin/uploads', {
    body: webpBytes(2560, 1700),
  });
  const thumb = await call(upload, 'POST', '/api/admin/uploads', {
    body: webpBytes(1280, 850),
  });
  expect(full.status).toBe(200);
  return { name, full: full.body, thumb: thumb.body };
}

describe('přihlášení přes GitHub', () => {
  test('povolený účet se přihlásí a cookie je chráněná', async () => {
    const response = await signIn();

    expect(response.headers.get('Location')).toBe(`${ORIGIN}/admin`);
    const header = response.headers
      .getSetCookie()
      .find((value) => value.startsWith('__Host-foto-session='))!;
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) {
      expect(header).toContain(flag);
    }
    const result = await call(catalog, 'GET', '/api/admin/catalog');
    expect(result.status).toBe(200);
    expect(result.body.login).toBe('karasekpetr');
    expect(result.body.galleries).toHaveLength(2);
  });

  test('cizí účet GitHubu odmítne a žádné přihlášení nevytvoří', async () => {
    github.tokens.set('ghu_cizi', { id: 999, login: 'karasekpetr' });

    const response = await signIn('ghu_cizi');

    expect(response.headers.get('Location')).toBe(`${ORIGIN}/admin?chyba=pristup`);
    expect(cookie).toBe('');
    expect(database.sqlite.prepare('SELECT * FROM sessions').all()).toEqual([]);
  });

  test('odmítne návrat s cizím state, bez cookie i s podvrženým kódem', async () => {
    const started = await call(login, 'GET', '/api/auth/login');
    const oauth = cookies(started.response)['__Host-foto-oauth'];
    const [state] = oauth.split('.');
    const attempts: Array<[string, string]> = [
      [`__Host-foto-oauth=${oauth}`, 'code=kod&state=cizi'],
      ['', `code=kod&state=${state}`],
      [`__Host-foto-oauth=${oauth}`, `code=neznamy&state=${state}`],
      [`__Host-foto-oauth=${oauth}`, `error=access_denied&state=${state}`],
    ];
    for (const [header, query] of attempts) {
      cookie = header;
      const result = await call(callback, 'GET', `/api/auth/callback?${query}`);
      expect(result.response.headers.get('Location')).toBe(
        `${ORIGIN}/admin?chyba=prihlaseni`,
      );
      expect(cookies(result.response)['__Host-foto-session']).toBeUndefined();
    }
  });

  test('bez nastavené aplikace vrátí uživatele se srozumitelným důvodem', async () => {
    delete env.GITHUB_CLIENT_SECRET;
    const result = await call(login, 'GET', '/api/auth/login');
    expect(result.response.headers.get('Location')).toBe(
      `${ORIGIN}/admin?chyba=nastaveni`,
    );
  });

  test('databáze neobsahuje token GitHubu ani hodnotu cookie', async () => {
    await signIn();
    const stored = JSON.stringify(
      database.sqlite.prepare('SELECT * FROM sessions').all(),
    );
    expect(stored).not.toContain('ghu_admin');
    expect(stored).not.toContain(cookie.split('session=')[1]);
  });

  test('přihlášení skončí odhlášením, vypršením i odebráním ze seznamu', async () => {
    await signIn();
    env.ADMIN_GITHUB_IDS = '1';
    expect((await call(catalog, 'GET', '/api/admin/catalog')).status).toBe(401);
    env.ADMIN_GITHUB_IDS = '317576785';
    expect((await call(catalog, 'GET', '/api/admin/catalog')).status).toBe(200);

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 8 * 3600 * 1000 + 1000 });
    expect((await call(catalog, 'GET', '/api/admin/catalog')).status).toBe(401);
    vi.useRealTimers();

    expect((await call(logout, 'POST', '/api/auth/logout')).status).toBe(200);
    expect((await call(catalog, 'GET', '/api/admin/catalog')).status).toBe(401);
  });
});

describe('ochrana administrace', () => {
  const handlers: Array<[string, Handler, string]> = [
    ['katalog', catalog, 'GET'],
    ['založení', createGallery, 'POST'],
    ['pořadí', saveOrder, 'PUT'],
    ['uložení', saveGallery, 'PUT'],
    ['fotka v záhlaví', saveHero, 'PUT'],
    ['texty stránek', saveTexts, 'PUT'],
    ['smazání galerie', deleteGallery, 'DELETE'],
    ['přidání fotek', addPhotos, 'POST'],
    ['smazání fotek', deletePhotos, 'DELETE'],
    ['náhled', preview, 'GET'],
    ['nahrání', upload, 'POST'],
    ['kontrola nasazení', pending, 'POST'],
    ['odhlášení', logout, 'POST'],
  ];

  test.each(handlers)('%s vyžaduje přihlášení', async (_name, handler, method) => {
    for (const value of ['', '__Host-foto-session=podvrh']) {
      cookie = value;
      const result = await call(handler, method, '/api/admin/x', {
        key: 'ticha-setkani',
      });
      expect(result.status).toBe(401);
    }
    expect(github.requests).toEqual([]);
  });

  test.each(handlers.filter(([, , method]) => method !== 'GET'))(
    '%s odmítne požadavek z jiného webu',
    async (_name, handler, method) => {
      await signIn();
      for (const origin of ['https://utok.example', 'null']) {
        const result = await call(handler, method, '/api/admin/x', {
          key: 'ticha-setkani',
          headers: { Origin: origin },
        });
        expect(result.status).toBe(403);
      }
    },
  );

  test('vypnuté přihlášení platí jen při přesném lokálním nastavení', async () => {
    const status = async (environment?: string, bypass?: string) => {
      env.ENVIRONMENT = environment;
      env.LOCAL_AUTH_BYPASS = bypass;
      return (await call(catalog, 'GET', '/api/admin/catalog')).status;
    };
    expect(await status('local', 'true')).toBe(200);
    expect(await status('production', 'true')).toBe(401);
    expect(await status(undefined, 'true')).toBe(401);
    expect(await status('local', 'TRUE')).toBe(401);
  });

  test('adresu GitHubu nelze mimo lokální prostředí přesměrovat', async () => {
    env.GITHUB_WEB_URL = 'https://utok.example';
    const result = await call(login, 'GET', '/api/auth/login');
    expect(new URL(result.response.headers.get('Location')!).origin).toBe(
      'https://github.com',
    );
  });
});

describe('správa galerií', () => {
  beforeEach(async () => {
    await signIn();
  });

  test('projde celý život galerie od založení po smazání', async () => {
    const created = await call(createGallery, 'POST', '/api/admin/galleries', {
      body: { title: 'Zimní Šumava' },
    });
    expect(created.body.gallery).toMatchObject({
      folderKey: 'zimni-sumava',
      status: 'draft',
      photos: [],
    });
    const key = 'zimni-sumava';

    const added = await call(addPhotos, 'POST', '/x', {
      key,
      body: {
        photos: [await uploadPhoto('DSC_1.jpg'), await uploadPhoto('DSC_2.jpg')],
      },
    });
    const gallery = added.body.gallery as {
      coverPhotoId: string;
      photos: Array<{ id: string }>;
    };
    const [first, second] = gallery.photos;
    expect(gallery.photos).toMatchObject([
      { name: 'DSC_1.jpg', ready: false, width: 2560, height: 1700 },
      { name: 'DSC_2.jpg', ready: false },
    ]);
    expect(first.id).toMatch(/^[0-9a-f]{32}$/);
    expect(gallery.coverPhotoId).toBe(first.id);
    expect(github.log[0]).toBe('Přidat fotografie do galerie Zimní Šumava (2)');
    expect(github.files).toContain(`public/${key}/${first.id}.webp`);
    expect(github.files).toContain(`public/${key}/${first.id}-nahled.webp`);

    const saved = await call(saveGallery, 'PUT', '/x', {
      key,
      body: {
        title: 'Šumava v zimě',
        introduction: 'Sníh.',
        status: 'published',
        coverPhotoId: second.id,
        photos: [
          { id: second.id, alt: '', caption: 'Ráno' },
          { id: first.id, alt: 'Les', caption: '' },
        ],
      },
    });
    expect(saved.status).toBe(200);

    // Dokud nejsou soubory na webu, veřejnost galerii nevidí.
    expect((await call(publicGallery, 'GET', '/x', { key })).status).toBe(404);
    for (const path of github.files) deployed.add(path.replace('public/', ''));
    expect((await call(pending, 'POST', '/x')).body.ready).toEqual([
      first.id,
      second.id,
    ]);

    const visible = await call(publicGallery, 'GET', '/x', { key });
    expect(visible.body.gallery).toMatchObject({
      title: 'Šumava v zimě',
      cover: { id: second.id, thumbUrl: `${PHOTOS}/${key}/${second.id}-nahled.webp` },
      photos: [
        {
          id: second.id,
          alt: 'Ráno',
          caption: 'Ráno',
          url: `${PHOTOS}/${key}/${second.id}.webp`,
        },
        { id: first.id, alt: 'Les' },
      ],
    });

    const reduced = await call(deletePhotos, 'DELETE', '/x', {
      key,
      body: { ids: [second.id] },
    });
    expect(reduced.body.gallery).toMatchObject({
      coverPhotoId: first.id,
      status: 'published',
      photos: [{ id: first.id }],
    });
    expect(github.files).toHaveLength(3);

    expect((await call(deleteGallery, 'DELETE', '/x', { key })).status).toBe(200);
    expect(github.files).toEqual(['README.md']);
    expect((await call(publicGallery, 'GET', '/x', { key })).status).toBe(404);
  });

  test('zveřejnění fotek dokončí i návštěva webu, když správce administraci zavřel', async () => {
    await call(addPhotos, 'POST', '/x', {
      key: 'ticha-setkani',
      body: { photos: [await uploadPhoto('nova.jpg')] },
    });
    const count = async () => {
      const result = await call(publicGalleries, 'GET', '/api/public/galleries');
      const galleries = result.body.galleries as Array<{ photos: unknown[] }>;
      return galleries.map((gallery) => gallery.photos.length);
    };

    expect(await count()).toEqual([3, 2]);
    for (const path of github.files) deployed.add(path.replace('public/', ''));
    await count();
    expect(await count()).toEqual([3, 3]);
  });

  test('když GitHub selže, databáze zůstane beze změny', async () => {
    const photo = await uploadPhoto('nova.jpg');
    const before = (await call(catalog, 'GET', '/x')).body;
    github.offline = true;

    const added = await call(addPhotos, 'POST', '/x', {
      key: 'ticha-setkani',
      body: { photos: [photo] },
    });
    const removed = await call(deleteGallery, 'DELETE', '/x', { key: 'ticha-setkani' });

    expect([added.status, removed.status]).toEqual([502, 502]);
    expect((await call(catalog, 'GET', '/x')).body).toEqual(before);
  });

  test('velkou galerii uloží v rámci limitu D1 na počet dotazů', async () => {
    const file = {
      sha: createHash('sha1').update('x').digest('hex'),
      width: 10,
      height: 10,
      mimeType: 'image/webp',
    };
    github.addBlob(Buffer.from('x'));
    const photos = Array.from({ length: 40 }, (_, index) => ({
      name: `${index}.jpg`,
      full: file,
      thumb: file,
    }));
    for (let round = 0; round < 3; round += 1) {
      await call(addPhotos, 'POST', '/x', { key: 'ticha-setkani', body: { photos } });
    }
    const current = (await call(catalog, 'GET', '/x')).body.galleries as Array<{
      photos: Array<{ id: string; name: string }>;
    }>;
    const reversed = [...current[1].photos].reverse();
    expect(reversed).toHaveLength(122);

    database.queries = 0;
    const saved = await call(saveGallery, 'PUT', '/x', {
      key: 'ticha-setkani',
      body: {
        title: 'Tichá setkání',
        introduction: '',
        status: 'published',
        coverPhotoId: null,
        photos: reversed.map(({ id }) => ({ id, alt: '', caption: '' })),
      },
    });

    expect(saved.status).toBe(200);
    expect(database.queries).toBeLessThan(20);
    expect(
      (saved.body.gallery as (typeof current)[0]).photos.map(({ id }) => id),
    ).toEqual(reversed.map(({ id }) => id));
  });

  test('náhled ukáže nepublikovanou galerii stejně jako web, prázdnou odmítne', async () => {
    const key = 'ticha-setkani';
    const published = await call(publicGallery, 'GET', '/x', { key });
    database.sqlite.exec("UPDATE galleries SET status = 'draft'");
    expect((await call(publicGallery, 'GET', '/x', { key })).status).toBe(404);
    expect((await call(preview, 'GET', '/x', { key })).body).toEqual(published.body);

    await call(createGallery, 'POST', '/x', { body: { title: 'Prázdná' } });
    expect((await call(preview, 'GET', '/x', { key: 'prazdna' })).status).toBe(404);
  });

  test('uloží pořadí galerií a zastaralý seznam odmítne', async () => {
    const order = (folderKeys: string[]) =>
      call(saveOrder, 'PUT', '/x', { body: { folderKeys } });

    expect((await order(['ticha-setkani', 'toulky-krajinou'])).status).toBe(200);
    const galleries = (await call(publicGalleries, 'GET', '/x')).body
      .galleries as Array<{ folderKey: string }>;
    expect(galleries.map(({ folderKey }) => folderKey)).toEqual([
      'ticha-setkani',
      'toulky-krajinou',
    ]);
    expect((await order(['ticha-setkani'])).status).toBe(409);
  });

  test('do záhlaví webu dá vybranou fotku, dokud ji web smí ukázat', async () => {
    type Photo = { id: string; url: string };
    type Catalog = {
      galleries: Array<{ cover: Photo; photos: Photo[] }>;
      hero: Photo | null;
    };
    const site = async () =>
      (await call(publicGalleries, 'GET', '/x')).body as unknown as Catalog;
    const choose = (photoId: unknown) =>
      call(saveHero, 'PUT', '/x', { body: { photoId } });
    const { galleries, hero } = await site();
    const automatic = galleries[0].cover;
    const chosen = galleries[1].photos[1];
    expect(hero).toEqual(automatic);

    expect((await choose(chosen.id)).body).toEqual({ heroPhotoId: chosen.id });
    expect((await site()).hero).toEqual(chosen);
    expect((await call(catalog, 'GET', '/x')).body.heroPhotoId).toBe(chosen.id);
    const page = await (await call(homePage, 'GET', '/')).response.text();
    expect(page).toContain(`<meta property="og:image" content="${chosen.url}" />`);
    expect(page).toContain(`<link rel="preload" as="image" href="${chosen.url}" />`);

    // Fotka ze skryté galerie ani nenasazená fotka na web nesmí, výběr ale zůstává.
    database.sqlite.exec(
      "UPDATE galleries SET status = 'draft' WHERE folder_key = 'ticha-setkani'",
    );
    expect((await site()).hero).toEqual(automatic);
    database.sqlite.exec("UPDATE galleries SET status = 'published'");
    database.sqlite.prepare('UPDATE photos SET ready = 0 WHERE id = ?').run(chosen.id);
    expect((await site()).hero).toEqual(automatic);
    database.sqlite.exec('UPDATE photos SET ready = 1');
    expect((await site()).hero).toEqual(chosen);

    expect((await choose('neexistuje')).status).toBe(404);
    expect((await choose(1)).status).toBe(400);
    expect((await choose(undefined)).status).toBe(400);
    expect((await site()).hero).toEqual(chosen);
    expect((await choose(null)).status).toBe(200);
    expect((await site()).hero).toEqual(automatic);

    await choose(chosen.id);
    database.sqlite.exec("UPDATE galleries SET status = 'draft'");
    expect(await site()).toEqual({ galleries: [], hero: null });
  });

  test('smazáním fotky nebo celé galerie se výběr do záhlaví zruší', async () => {
    const heroPhotoId = async () =>
      (await call(catalog, 'GET', '/x')).body.heroPhotoId as string | null;
    const galleries = (await call(catalog, 'GET', '/x')).body.galleries as Array<{
      folderKey: string;
      photos: Array<{ id: string }>;
    }>;
    const { photos } = galleries.find((item) => item.folderKey === 'ticha-setkani')!;

    await call(saveHero, 'PUT', '/x', { body: { photoId: photos[0].id } });
    const removed = await call(deletePhotos, 'DELETE', '/x', {
      key: 'ticha-setkani',
      body: { ids: [photos[0].id] },
    });
    expect(removed.status).toBe(200);
    expect(await heroPhotoId()).toBeNull();

    await call(saveHero, 'PUT', '/x', { body: { photoId: photos[1].id } });
    expect(await heroPhotoId()).toBe(photos[1].id);
    const deleted = await call(deleteGallery, 'DELETE', '/x', { key: 'ticha-setkani' });
    expect(deleted.status).toBe(200);
    expect(await heroPhotoId()).toBeNull();
  });

  test('uložení neprojde, když se fotky mezitím změnily v jiném okně', async () => {
    const result = await call(saveGallery, 'PUT', '/x', {
      key: 'ticha-setkani',
      body: {
        title: 'X',
        introduction: '',
        status: 'draft',
        coverPhotoId: null,
        photos: [],
      },
    });
    expect(result.status).toBe(409);
    expect(result.body.error).toContain('mezitím změnily');
  });

  test('po smazání všech fotek přestane být galerie publikovaná', async () => {
    const current = (await call(catalog, 'GET', '/x')).body.galleries as Array<{
      photos: Array<{ id: string }>;
    }>;
    const result = await call(deletePhotos, 'DELETE', '/x', {
      key: 'ticha-setkani',
      body: { ids: current[1].photos.map(({ id }) => id) },
    });
    expect(result.body.gallery).toMatchObject({
      status: 'draft',
      coverPhotoId: null,
      photos: [],
    });
  });

  test('nepřijme soubor, který není obrázek, ani příliš velký soubor', async () => {
    const html = new TextEncoder().encode('<script>alert(1)</script>');
    const fake = await call(upload, 'POST', '/x', {
      body: html,
      headers: { 'Content-Type': 'image/webp' },
    });
    expect(fake.status).toBe(400);

    // TIFF převádí už prohlížeč, originál se na server nikdy nedostane.
    const tiff = await call(upload, 'POST', '/x', {
      body: writeTiff({ width: 4, height: 4, samples: Array(48).fill(9) }),
      headers: { 'Content-Type': 'image/webp' },
    });
    expect(tiff.status).toBe(400);

    const huge = await call(upload, 'POST', '/x', {
      body: new Uint8Array(8 * 1024 * 1024 + 1),
    });
    expect(huge.status).toBe(413);
    expect(github.blobs.size).toBe(1);
  });

  test('neexistující galerie vrátí 404 dřív, než se cokoli zapíše', async () => {
    const photo = await uploadPhoto('a.jpg');
    const result = await call(addPhotos, 'POST', '/x', {
      key: 'neni',
      body: { photos: [photo] },
    });
    expect(result.status).toBe(404);
    expect(github.log).toEqual(['Začátek']);
  });
});

describe('testovací web', () => {
  const key = 'ticha-setkani';
  let production: string[];

  beforeEach(async () => {
    env.ENVIRONMENT = 'devel';
    env.PHOTOS_FOLDER = 'devel';
    // Testovací databáze začíná s odkazy na soubory ostrého webu.
    for (const row of database.sqlite
      .prepare('SELECT file_path, thumb_path FROM photos')
      .all()) {
      github.pushFile(`public/${row.file_path}`);
      github.pushFile(`public/${row.thumb_path}`);
    }
    production = github.files;
    await signIn();
    await call(addPhotos, 'POST', '/x', {
      key,
      body: { photos: [await uploadPhoto('zkouska.jpg')] },
    });
  });

  const added = () => github.files.filter((path) => !production.includes(path));

  test('ukládá fotky do vlastní složky a správce ví, že jde o test', async () => {
    expect(added()).toHaveLength(2);
    expect(added().every((path) => path.startsWith(`public/devel/${key}/`))).toBe(true);
    expect((await call(catalog, 'GET', '/x')).body.testing).toBe(true);
  });

  test('smazání galerie ani fotek se nedotkne souborů ostrého webu', async () => {
    const galleries = (await call(catalog, 'GET', '/x')).body.galleries as Array<{
      folderKey: string;
      photos: Array<{ id: string }>;
    }>;
    const [shared] = galleries.find((item) => item.folderKey === key)!.photos;
    const commits = github.log.length;
    const removed = await call(deletePhotos, 'DELETE', '/x', {
      key,
      body: { ids: [shared.id] },
    });
    expect(removed.body.gallery).toMatchObject({ photos: [{}, {}] });
    expect(github.log).toHaveLength(commits);

    expect((await call(deleteGallery, 'DELETE', '/x', { key })).status).toBe(200);
    expect(github.files).toEqual(production);
  });
});

describe('náhled při sdílení', () => {
  const html = async (handler: Handler, path: string) => {
    const { response } = await call(handler, 'GET', path, {
      headers: { 'If-None-Match': '"stary"' },
    });
    return response.text();
  };

  test('úvodní stránka i galerie dostanou název a obrázek', async () => {
    const home = await html(homePage, '/');
    expect(home).toContain('<title>Petr Karásek — Fotografické portfolio</title>');
    expect(home).toMatch(
      /<meta property="og:image" content="https:\/\/photos\.example\/toulky-krajinou\/[0-9a-f]+\.webp" \/>/,
    );
    expect(home).toContain('<link rel="preload" as="image"');
    expect(home).toContain('Stránka');

    const gallery = await html(galleryPage, '/gallery?slug=ticha-setkani');
    expect(gallery).toContain('<title>Tichá setkání — Petr Karásek</title>');
    expect(gallery).toContain('Portréty tvorů');
    // Stránka bez údajů nesmí přijít jako nezměněná (304).
    expect(assetRequests.every((item) => !item.headers.has('If-None-Match'))).toBe(
      true,
    );
  });

  test('text z databáze nemůže do stránky vložit HTML', async () => {
    database.sqlite.exec(
      `UPDATE galleries SET title = '</title><script>alert("x")</script>', introduction = '"><b>$&'`,
    );
    const page = await html(galleryPage, '/gallery?slug=ticha-setkani');
    expect(page).not.toContain('<script>');
    expect(page).toContain('content="&quot;&gt;&lt;b&gt;$&amp;"');
  });

  test('neznámá nebo skrytá galerie a výpadek databáze vrátí původní stránku', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const original = await html(galleryPage, '/gallery?slug=neni');
    expect(original).toContain('<title>Původní</title>');
    database.sqlite.exec("UPDATE galleries SET status = 'draft'");
    expect(await html(galleryPage, '/gallery?slug=ticha-setkani')).toBe(original);
    database.sqlite.exec('DROP TABLE photos');
    expect(await html(homePage, '/')).toBe(original);
  });
});

describe('texty stránek', () => {
  const save = (texts: unknown) =>
    call(saveTexts, 'PUT', '/api/admin/texts', { body: { texts } });
  /** Texty tak, jak je dostane návštěvník; klíčem je atribut data-text. */
  const shown = async (handler: Handler, path: string) => {
    const page = (await call(handler, 'GET', path)).response;
    const html = await page.text();
    const places = html.matchAll(
      /<(\w+)[^>]*\sdata-text="([^"]+)"[^>]*>([\s\S]*?)<\/\1>/g,
    );
    return {
      html,
      texts: Object.fromEntries(
        [...places].map(([, , key, content]) => [
          key,
          content
            .split('</p>')
            .map((part) =>
              part
                .replace(/<[^>]*>/g, '')
                .replace(/\s+/g, ' ')
                .trim(),
            )
            .filter(Boolean)
            .join('\n\n'),
        ]),
      ),
    };
  };

  beforeEach(async () => {
    env.ASSETS.fetch = async (request) => {
      const name = new URL(request.url).pathname === '/' ? 'index' : 'about';
      return new Response(readFileSync(`${name}.html`, 'utf8'));
    };
    await signIn();
  });

  test('stránky obsahují každý text a jeho původní znění se shoduje s administrací', async () => {
    const pages = {
      ...(await shown(homePage, '/')).texts,
      ...(await shown(aboutPage, '/about')).texts,
    };
    expect(pages).toEqual(
      Object.fromEntries(
        Object.entries(SITE_TEXTS).map(([key, { original }]) => [key, original]),
      ),
    );
    for (const { original, max } of Object.values(SITE_TEXTS)) {
      expect(original.length).toBeLessThanOrEqual(max);
    }
  });

  test('změněný text dostane návštěvník rovnou ve stránce i v náhledu pro sdílení', async () => {
    const saved = await save({
      'about-body': 'První.\r\n\r\nDruhý\nřádek.',
      'about-title-3': ' Tvořím. ',
      'home-lead': 'Hory\n a voda.',
    });
    expect(saved.status).toBe(200);
    expect(saved.body.texts['about-title-3']).toEqual({
      value: 'Tvořím.',
      original: 'Fotografuji.',
      max: 14,
    });
    expect((await call(catalog, 'GET', '/api/admin/catalog')).body.texts).toEqual(
      saved.body.texts,
    );

    const about = await shown(aboutPage, '/about');
    expect(about.html).toContain('<p>První.</p>\n<p>Druhý<br />řádek.</p></div>');
    expect(about.texts['about-title-3']).toBe('Tvořím.');
    expect(about.texts['about-title-1']).toBe('Dívám se.');
    const home = await shown(homePage, '/');
    expect(home.texts['home-lead']).toBe('Hory a voda.');
    expect(home.html).toContain(
      '<meta property="og:description" content="Hory a voda." />',
    );
  });

  test('prázdný nebo původní text vrátí stránku do původní podoby', async () => {
    const before = (await shown(aboutPage, '/about')).html;
    await save({ 'about-title-1': 'Jinak.', 'about-lead': 'Jinak.' });
    expect((await shown(aboutPage, '/about')).html).not.toBe(before);
    await save({
      'about-title-1': '  ',
      'about-lead': SITE_TEXTS['about-lead'].original,
    });
    expect((await shown(aboutPage, '/about')).html).toBe(before);
    expect(database.sqlite.prepare('SELECT * FROM site_texts').all()).toEqual([]);
  });

  test('nepustí do stránky HTML ani delší text, než na jaký je návrh', async () => {
    await save({ 'home-title-1': '<b>$&"' });
    const { html } = await shown(homePage, '/');
    expect(html).toContain('data-text="home-title-1">&lt;b&gt;$&amp;&quot;</span>');

    for (const texts of [
      { 'home-title-1': 'Jedenáct zn' },
      { 'home-title-1': 5 },
      { neznamy: 'x' },
      { __proto__: null, constructor: 'x' },
      'text',
    ]) {
      expect((await save(texts)).status).toBe(400);
    }
    expect((await shown(homePage, '/')).html).toBe(html);
  });

  test('texty platí i na webu bez galerií a výpadek databáze ukáže původní', async () => {
    const original = (await shown(homePage, '/')).texts;
    await save({ 'home-title-1': 'Ticho.' });
    database.sqlite.exec("UPDATE galleries SET status = 'draft'");
    expect((await shown(homePage, '/')).texts['home-title-1']).toBe('Ticho.');

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    database.sqlite.exec('DROP TABLE site_texts');
    expect((await shown(homePage, '/')).texts).toEqual(original);
  });
});

describe('veřejné API', () => {
  test('ukáže jen publikované galerie', async () => {
    database.sqlite.exec(
      "UPDATE galleries SET status = 'draft' WHERE folder_key = 'ticha-setkani'",
    );
    const list = await call(publicGalleries, 'GET', '/x');
    expect(list.body.galleries).toMatchObject([
      { folderKey: 'toulky-krajinou', photos: [{}, {}, {}] },
    ]);
    const detail = await call(publicGallery, 'GET', '/x', { key: 'ticha-setkani' });
    expect(detail.status).toBe(404);
    expect(detail.body.error).toBe('Galerie nebyla nalezena.');
  });

  test('fotografii bez popisu doplní náhradní alternativní text', async () => {
    database.sqlite.exec("UPDATE photos SET alt_text = '', caption = ''");
    const detail = await call(publicGallery, 'GET', '/x', { key: 'ticha-setkani' });
    expect(detail.body.gallery).toMatchObject({
      photos: [
        { alt: 'Tichá setkání – fotografie 1' },
        { alt: 'Tichá setkání – fotografie 2' },
      ],
    });
  });
});
