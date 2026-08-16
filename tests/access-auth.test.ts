import { beforeAll, describe, expect, test, vi } from 'vitest';

import {
  AccessAuthenticationError,
  type AccessJwk,
  validateAccessRequest,
} from '../functions/_lib/access-auth';

const teamDomain = 'https://example.cloudflareaccess.com';
const audience = 'expected-audience';
const now = 1_800_000_000;
let privateKey: CryptoKey;
let publicJwk: AccessJwk;

function encode(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

async function token(
  claims: Record<string, unknown> = {},
  signingKey: CryptoKey = privateKey,
  kid = 'test-key',
): Promise<string> {
  const header = encode({ alg: 'RS256', kid, typ: 'JWT' });
  const payload = encode({
    iss: teamDomain,
    aud: audience,
    exp: now + 300,
    nbf: now - 60,
    email: 'spravce@example.cz',
    ...claims,
  });
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    signingKey,
    Buffer.from(`${header}.${payload}`),
  );
  return `${header}.${payload}.${Buffer.from(signature).toString('base64url')}`;
}

function request(assertion?: string, emailHeader?: string): Request {
  const headers = new Headers();
  if (assertion) headers.set('Cf-Access-Jwt-Assertion', assertion);
  if (emailHeader) headers.set('Cf-Access-Authenticated-User-Email', emailHeader);
  return new Request('https://gallery.example/api/admin/catalog', { headers });
}

function environment(overrides: Record<string, string> = {}) {
  return {
    ACCESS_TEAM_DOMAIN: teamDomain,
    ACCESS_AUD: audience,
    ENVIRONMENT: 'production',
    LOCAL_AUTH_BYPASS: 'false',
    ...overrides,
  };
}

function dependencies(
  fetcher = vi.fn(async () => Response.json({ keys: [publicJwk] })),
) {
  return { fetch: fetcher, now: () => now, certCache: new Map() };
}

beforeAll(async () => {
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
  privateKey = pair.privateKey;
  publicJwk = {
    ...(await crypto.subtle.exportKey('jwk', pair.publicKey)),
    kid: 'test-key',
    alg: 'RS256',
    use: 'sig',
  };
});

describe('Cloudflare Access authentication', () => {
  test('accepts a valid RS256 assertion and returns its email identity', async () => {
    await expect(
      validateAccessRequest(request(await token()), environment(), dependencies()),
    ).resolves.toEqual({ email: 'spravce@example.cz' });
  });

  test('fetches certificates from the team endpoint and reuses a supplied cache', async () => {
    const fetcher = vi.fn(async () => Response.json({ keys: [publicJwk] }));
    const deps = dependencies(fetcher);
    const assertion = await token();

    await validateAccessRequest(request(assertion), environment(), deps);
    await validateAccessRequest(request(assertion), environment(), deps);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(
      `${teamDomain}/cdn-cgi/access/certs`,
      expect.objectContaining({ headers: { Accept: 'application/json' } }),
    );
  });

  test('refreshes cached certificates once when Access rotates to a new key id', async () => {
    const rotatedPair = await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify'],
    );
    const rotatedJwk: AccessJwk = {
      ...(await crypto.subtle.exportKey('jwk', rotatedPair.publicKey)),
      kid: 'rotated-key',
      alg: 'RS256',
      use: 'sig',
    };
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json(
          { keys: [publicJwk] },
          { headers: { 'Cache-Control': 'public, max-age=300' } },
        ),
      )
      .mockResolvedValueOnce(Response.json({ keys: [rotatedJwk] }));

    await expect(
      validateAccessRequest(
        request(await token({}, rotatedPair.privateKey, 'rotated-key')),
        environment(),
        dependencies(fetcher),
      ),
    ).resolves.toEqual({ email: 'spravce@example.cz' });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  test('expires certificate cache entries according to cache-control max-age', async () => {
    let currentTime = now;
    const fetcher = vi.fn(async () =>
      Response.json(
        { keys: [publicJwk] },
        { headers: { 'Cache-Control': 'public, max-age=1' } },
      ),
    );
    const deps = {
      fetch: fetcher,
      now: () => currentTime,
      certCache: new Map(),
    };
    const assertion = await token();

    await validateAccessRequest(request(assertion), environment(), deps);
    currentTime += 2;
    await validateAccessRequest(request(assertion), environment(), deps);

    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  test.each([
    [{ ENVIRONMENT: 'local', LOCAL_AUTH_BYPASS: 'false' }],
    [{ ENVIRONMENT: 'production', LOCAL_AUTH_BYPASS: 'true' }],
    [{ ENVIRONMENT: 'production', LOCAL_AUTH_BYPASS: 'false' }],
    [{ ENVIRONMENT: 'LOCAL', LOCAL_AUTH_BYPASS: 'true' }],
  ])(
    'rejects a missing assertion outside the exact local bypass',
    async (overrides) => {
      await expect(
        validateAccessRequest(
          request(undefined, 'forged@example.cz'),
          environment(overrides),
          dependencies(),
        ),
      ).rejects.toMatchObject({
        message: 'Přihlášení správce chybí nebo není platné.',
        status: 401,
      });
    },
  );

  test('allows bypass only when both local flags match exactly', async () => {
    await expect(
      validateAccessRequest(
        request(),
        environment({ ENVIRONMENT: 'local', LOCAL_AUTH_BYPASS: 'true' }),
        dependencies(),
      ),
    ).resolves.toEqual({ email: 'local@localhost' });
  });

  test.each([
    [{ iss: 'https://other.cloudflareaccess.com' }, 'wrong issuer'],
    [{ aud: 'other-audience' }, 'wrong audience'],
    [{ exp: now }, 'expired token'],
    [{ nbf: now + 1 }, 'not-yet-valid token'],
    [{ email: '' }, 'missing email'],
  ])('rejects a $1', async (claims, _description) => {
    void _description;
    await expect(
      validateAccessRequest(
        request(await token(claims)),
        environment(),
        dependencies(),
      ),
    ).rejects.toBeInstanceOf(AccessAuthenticationError);
  });

  test('rejects a token signed by an untrusted key', async () => {
    const otherPair = await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify'],
    );

    await expect(
      validateAccessRequest(
        request(await token({}, otherPair.privateKey)),
        environment(),
        dependencies(),
      ),
    ).rejects.toBeInstanceOf(AccessAuthenticationError);
  });
});
