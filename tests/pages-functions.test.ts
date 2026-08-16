import { afterEach, describe, expect, test, vi } from 'vitest';

import type { AccessJwk } from '../functions/_lib/access-auth';
import type { D1Database, D1PreparedStatement, D1Result } from '../functions/_lib/d1';
import { onRequestGet as getAdminCatalog } from '../functions/api/admin/catalog';
import { onRequestPut as updateGallery } from '../functions/api/admin/galleries/[folderKey]';
import { onRequestPut as updateGalleryOrder } from '../functions/api/admin/galleries/order';
import { onRequestGet as getPublicGalleries } from '../functions/api/public/galleries';
import { onRequestGet as getPublicGallery } from '../functions/api/public/galleries/[folderKey]';

const galleries = [
  {
    folder_key: 'toulky-krajinou',
    title: 'Toulky krajinou',
    introduction: 'Úvod',
    cover_filename: 'img1.jpeg',
    sort_order: 0,
    status: 'published',
    metadata_configured: 1,
  },
  {
    folder_key: 'ticha-setkani',
    title: 'Tichá setkání',
    introduction: '',
    cover_filename: null,
    sort_order: 1,
    status: 'draft',
    metadata_configured: 1,
  },
];

const photos = [
  {
    folder_key: 'toulky-krajinou',
    filename: 'img1.jpeg',
    alt_text: 'Lesní cesta',
    caption: null,
    sort_order: 0,
  },
];

class EndpointStatement implements D1PreparedStatement {
  readonly bound: unknown[] = [];

  constructor(readonly query: string) {}

  bind(...values: unknown[]): D1PreparedStatement {
    this.bound.push(...values);
    return this;
  }

  async first<T>(): Promise<T | null> {
    const result = await this.all<T>();
    return result.results[0] ?? null;
  }

  async all<T>(): Promise<D1Result<T>> {
    const source = this.query.includes('FROM photo_metadata') ? photos : galleries;
    const filtered = this.query.includes('WHERE status = ?')
      ? source.filter((row) => 'status' in row && row.status === this.bound[0])
      : source;
    return { success: true, results: filtered as T[] };
  }

  async run(): Promise<D1Result> {
    throw new Error('Handlers must not run update statements individually.');
  }
}

class EndpointDatabase implements D1Database {
  readonly statements: EndpointStatement[] = [];
  readonly batches: D1PreparedStatement[][] = [];

  prepare(query: string): D1PreparedStatement {
    const statement = new EndpointStatement(query);
    this.statements.push(statement);
    return statement;
  }

  async batch(statements: D1PreparedStatement[]): Promise<D1Result[]> {
    this.batches.push(statements);
    return statements.map(() => ({ success: true, results: [] }));
  }
}

function environment(database: EndpointDatabase, local = true) {
  return {
    DB: database,
    ENVIRONMENT: local ? 'local' : 'production',
    LOCAL_AUTH_BYPASS: local ? 'true' : 'false',
  };
}

function context(
  url: string,
  database: EndpointDatabase,
  options: RequestInit & { params?: Record<string, string> } = {},
) {
  const { params = {}, ...init } = options;
  return {
    request: new Request(url, init),
    env: environment(database),
    params,
  };
}

async function json(response: Response) {
  return response.json() as Promise<Record<string, unknown>>;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('public gallery Pages Functions', () => {
  test('GET /api/public/galleries returns only published database galleries', async () => {
    const response = await getPublicGalleries(
      context('https://gallery.example/api/public/galleries', new EndpointDatabase()),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    await expect(json(response)).resolves.toMatchObject({
      galleries: [{ folderKey: 'toulky-krajinou', title: 'Toulky krajinou' }],
    });
  });

  test('GET /api/public/galleries/:folderKey returns 404 for a draft', async () => {
    const response = await getPublicGallery(
      context(
        'https://gallery.example/api/public/galleries/ticha-setkani',
        new EndpointDatabase(),
        { params: { folderKey: 'ticha-setkani' } },
      ),
    );

    expect(response.status).toBe(404);
    await expect(json(response)).resolves.toEqual({
      error: 'Galerie nebyla nalezena.',
    });
  });
});

describe('admin gallery Pages Functions', () => {
  test('every admin handler rejects a missing Access assertion outside local bypass', async () => {
    const handlers = [
      () =>
        getAdminCatalog({
          ...context(
            'https://gallery.example/api/admin/catalog',
            new EndpointDatabase(),
          ),
          env: environment(new EndpointDatabase(), false),
        }),
      () =>
        updateGallery({
          ...context(
            'https://gallery.example/api/admin/galleries/toulky-krajinou',
            new EndpointDatabase(),
            { method: 'PUT', body: '{}' },
          ),
          env: environment(new EndpointDatabase(), false),
          params: { folderKey: 'toulky-krajinou' },
        }),
      () =>
        updateGalleryOrder({
          ...context(
            'https://gallery.example/api/admin/galleries/order',
            new EndpointDatabase(),
            { method: 'PUT', body: '{}' },
          ),
          env: environment(new EndpointDatabase(), false),
        }),
    ];

    for (const call of handlers) {
      const response = await call();
      expect(response.status).toBe(401);
      await expect(json(response)).resolves.toEqual({
        error: 'Přihlášení správce chybí nebo není platné.',
      });
    }
  });

  test('GET /api/admin/catalog returns the full catalog after local authentication', async () => {
    const response = await getAdminCatalog(
      context('https://gallery.example/api/admin/catalog', new EndpointDatabase()),
    );

    expect(response.status).toBe(200);
    const body = await json(response);
    expect(body.galleries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ folderKey: 'toulky-krajinou', configured: true }),
        expect.objectContaining({ folderKey: 'ticha-setkani', configured: true }),
      ]),
    );
  });

  test('GET /api/admin/catalog accepts a valid production Access assertion', async () => {
    const pair = await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify'],
    );
    const publicJwk: AccessJwk = {
      ...(await crypto.subtle.exportKey('jwk', pair.publicKey)),
      kid: 'handler-key',
      alg: 'RS256',
      use: 'sig',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ keys: [publicJwk] })),
    );
    const teamDomain = 'https://handler.cloudflareaccess.com';
    const encode = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString('base64url');
    const encodedHeader = encode({ alg: 'RS256', kid: 'handler-key' });
    const encodedClaims = encode({
      iss: teamDomain,
      aud: 'handler-audience',
      exp: Math.floor(Date.now() / 1000) + 60,
      email: 'spravce@example.cz',
    });
    const signature = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      pair.privateKey,
      Buffer.from(`${encodedHeader}.${encodedClaims}`),
    );
    const assertion = `${encodedHeader}.${encodedClaims}.${Buffer.from(signature).toString('base64url')}`;
    const database = new EndpointDatabase();
    const base = context('https://gallery.example/api/admin/catalog', database, {
      headers: { 'Cf-Access-Jwt-Assertion': assertion },
    });

    const response = await getAdminCatalog({
      ...base,
      env: {
        DB: database,
        ENVIRONMENT: 'production',
        LOCAL_AUTH_BYPASS: 'false',
        ACCESS_TEAM_DOMAIN: teamDomain,
        ACCESS_AUD: 'handler-audience',
      },
    });

    expect(response.status).toBe(200);
    await expect(json(response)).resolves.toHaveProperty('galleries');
  });

  test('PUT /api/admin/galleries/:folderKey returns validation errors as Czech JSON', async () => {
    const response = await updateGallery(
      context(
        'https://gallery.example/api/admin/galleries/unknown',
        new EndpointDatabase(),
        { method: 'PUT', body: '{}', params: { folderKey: 'unknown' } },
      ),
    );

    expect(response.status).toBe(400);
    await expect(json(response)).resolves.toEqual({ error: 'Neznámá složka galerie.' });
  });

  test('PUT /api/admin/galleries/:folderKey updates the complete document atomically', async () => {
    const database = new EndpointDatabase();
    const document = {
      title: 'Toulky krajinou',
      introduction: 'Nový úvod',
      coverFilename: 'img1.jpeg',
      order: 0,
      status: 'published',
      purgeStaleMetadata: false,
      photos: [
        { filename: 'img1.jpeg', alt: 'Lesní cesta', caption: null, order: 0 },
        { filename: 'img5.jpg', alt: 'Horské jezero', caption: null, order: 1 },
        { filename: 'img3.jpeg', alt: 'Louka', caption: null, order: 2 },
      ],
    };
    const response = await updateGallery(
      context('https://gallery.example/api/admin/galleries/toulky-krajinou', database, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(document),
        params: { folderKey: 'toulky-krajinou' },
      }),
    );

    expect(response.status).toBe(200);
    await expect(json(response)).resolves.toEqual({ gallery: document });
    expect(database.batches).toHaveLength(1);
    expect(database.batches[0]).toHaveLength(4);
    expect(
      database.statements.some((statement) =>
        statement.query.includes('DELETE FROM photo_metadata'),
      ),
    ).toBe(false);
  });

  test('PUT /api/admin/galleries/order updates the exact manifest set atomically', async () => {
    const database = new EndpointDatabase();
    const response = await updateGalleryOrder(
      context('https://gallery.example/api/admin/galleries/order', database, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderKeys: ['toulky-krajinou', 'ticha-setkani'] }),
      }),
    );

    expect(response.status).toBe(200);
    await expect(json(response)).resolves.toEqual({
      folderKeys: ['toulky-krajinou', 'ticha-setkani'],
    });
    expect(database.batches).toHaveLength(1);
    expect(database.batches[0]).toHaveLength(2);
  });
});
