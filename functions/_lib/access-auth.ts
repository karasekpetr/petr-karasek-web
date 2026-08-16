export interface AccessEnvironment {
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  ENVIRONMENT?: string;
  LOCAL_AUTH_BYPASS?: string;
}

export interface AccessIdentity {
  email: string;
}

type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface AccessDependencies {
  fetch?: Fetcher;
  now?: () => number;
  certCache?: Map<string, Promise<CachedCertificates>>;
  crypto?: Crypto;
}

export interface AccessJwk extends JsonWebKey {
  alg?: string;
  kid?: string;
  use?: string;
}

interface JwtHeader {
  alg?: unknown;
  kid?: unknown;
}

interface JwtClaims {
  iss?: unknown;
  aud?: unknown;
  exp?: unknown;
  nbf?: unknown;
  email?: unknown;
}

interface CachedCertificates {
  keys: AccessJwk[];
  expiresAt: number;
}

const DEFAULT_CERT_CACHE_SECONDS = 300;
const sharedCertCache = new Map<string, Promise<CachedCertificates>>();

export class AccessAuthenticationError extends Error {
  readonly status = 401;
}

function authenticationFailed(): AccessAuthenticationError {
  return new AccessAuthenticationError('Přihlášení správce chybí nebo není platné.');
}

function normalizeTeamDomain(value: string): string {
  return value.replace(/\/+$/, '');
}

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padding = '='.repeat((4 - (normalized.length % 4)) % 4);
  const decoded = atob(normalized + padding);
  const bytes = new Uint8Array(decoded.length);
  for (let index = 0; index < decoded.length; index += 1) {
    bytes[index] = decoded.charCodeAt(index);
  }
  return bytes;
}

function decodeJson<T>(value: string): T {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value))) as T;
}

async function fetchCertificates(
  certUrl: string,
  fetcher: Fetcher,
  cache: Map<string, Promise<CachedCertificates>>,
  now: number,
  forceRefresh = false,
): Promise<AccessJwk[]> {
  if (forceRefresh) cache.delete(certUrl);
  let pending = cache.get(certUrl);
  if (pending) {
    const cached = await pending;
    if (cached.expiresAt > now) return cached.keys;
    cache.delete(certUrl);
  }

  pending = fetcher(certUrl, { headers: { Accept: 'application/json' } }).then(
    async (response) => {
      if (!response.ok) throw authenticationFailed();
      const body = (await response.json()) as { keys?: unknown };
      if (!Array.isArray(body.keys)) throw authenticationFailed();
      const maxAgeMatch = response.headers
        .get('Cache-Control')
        ?.match(/(?:^|,)\s*max-age=(\d+)\s*(?:,|$)/i);
      const maxAge = maxAgeMatch
        ? Number.parseInt(maxAgeMatch[1], 10)
        : DEFAULT_CERT_CACHE_SECONDS;
      return { keys: body.keys as AccessJwk[], expiresAt: now + maxAge };
    },
  );
  cache.set(certUrl, pending);
  try {
    return (await pending).keys;
  } catch (error) {
    cache.delete(certUrl);
    throw error;
  }
}

function hasExpectedAudience(audienceClaim: unknown, expected: string): boolean {
  return (
    audienceClaim === expected ||
    (Array.isArray(audienceClaim) &&
      audienceClaim.some((audience) => audience === expected))
  );
}

export async function validateAccessRequest(
  request: Request,
  environment: AccessEnvironment,
  dependencies: AccessDependencies = {},
): Promise<AccessIdentity> {
  if (environment.ENVIRONMENT === 'local' && environment.LOCAL_AUTH_BYPASS === 'true') {
    return { email: 'local@localhost' };
  }

  try {
    const assertion = request.headers.get('Cf-Access-Jwt-Assertion');
    const teamDomainValue = environment.ACCESS_TEAM_DOMAIN;
    const expectedAudience = environment.ACCESS_AUD;
    if (!assertion || !teamDomainValue || !expectedAudience)
      throw authenticationFailed();

    const segments = assertion.split('.');
    if (segments.length !== 3) throw authenticationFailed();
    const [encodedHeader, encodedClaims, encodedSignature] = segments;
    const header = decodeJson<JwtHeader>(encodedHeader);
    const claims = decodeJson<JwtClaims>(encodedClaims);
    if (header.alg !== 'RS256' || typeof header.kid !== 'string') {
      throw authenticationFailed();
    }

    const teamDomain = normalizeTeamDomain(teamDomainValue);
    const now = dependencies.now?.() ?? Math.floor(Date.now() / 1000);
    if (
      typeof claims.iss !== 'string' ||
      normalizeTeamDomain(claims.iss) !== teamDomain ||
      !hasExpectedAudience(claims.aud, expectedAudience) ||
      typeof claims.exp !== 'number' ||
      claims.exp <= now ||
      (claims.nbf !== undefined &&
        (typeof claims.nbf !== 'number' || claims.nbf > now)) ||
      typeof claims.email !== 'string' ||
      !claims.email.trim()
    ) {
      throw authenticationFailed();
    }

    const fetcher = dependencies.fetch ?? globalThis.fetch.bind(globalThis);
    const cryptoProvider = dependencies.crypto ?? globalThis.crypto;
    const certUrl = `${teamDomain}/cdn-cgi/access/certs`;
    const fetcherCache = dependencies.certCache ?? sharedCertCache;
    const keys = await fetchCertificates(certUrl, fetcher, fetcherCache, now);
    let key = keys.find(
      (candidate) =>
        candidate.kid === header.kid &&
        candidate.kty === 'RSA' &&
        (candidate.alg === undefined || candidate.alg === 'RS256') &&
        (candidate.use === undefined || candidate.use === 'sig'),
    );
    if (!key) {
      const refreshedKeys = await fetchCertificates(
        certUrl,
        fetcher,
        fetcherCache,
        now,
        true,
      );
      key = refreshedKeys.find(
        (candidate) =>
          candidate.kid === header.kid &&
          candidate.kty === 'RSA' &&
          (candidate.alg === undefined || candidate.alg === 'RS256') &&
          (candidate.use === undefined || candidate.use === 'sig'),
      );
    }
    if (!key) throw authenticationFailed();

    const publicKey = await cryptoProvider.subtle.importKey(
      'jwk',
      key,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const valid = await cryptoProvider.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      publicKey,
      decodeBase64Url(encodedSignature),
      new TextEncoder().encode(`${encodedHeader}.${encodedClaims}`),
    );
    if (!valid) throw authenticationFailed();

    return { email: claims.email.trim() };
  } catch (error) {
    if (error instanceof AccessAuthenticationError) throw error;
    throw authenticationFailed();
  }
}
