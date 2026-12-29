import type { D1Database } from './d1';
import { ApiError } from './errors';
import { GalleryRepository } from './gallery-repository';
import { type FileChange, GitHubPhotoStore } from './github';
import { findSession, readCookie, SESSION_COOKIE } from './session';

export interface AppEnvironment {
  DB: D1Database;
  /** Sestavené stránky webu. */
  ASSETS: { fetch(request: Request): Promise<Response> };
  PHOTOS_BASE_URL: string;
  PHOTOS_REPOSITORY: string;
  /** Složka prostředí ve společném úložišti; ostrý web ji má prázdnou. */
  PHOTOS_FOLDER: string;
  /** Číselná ID GitHub účtů oddělená čárkou. */
  ADMIN_GITHUB_IDS?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  ENVIRONMENT?: string;
  LOCAL_AUTH_BYPASS?: string;
  /** Náhradní adresy GitHubu pro testy; platí jen při ENVIRONMENT=local. */
  GITHUB_API_URL?: string;
  GITHUB_WEB_URL?: string;
  LOCAL_GITHUB_TOKEN?: string;
}

export interface PagesFunctionContext {
  request: Request;
  env: AppEnvironment;
  params?: Record<string, string | string[]>;
  waitUntil?: (promise: Promise<unknown>) => void;
}

export interface AdminIdentity {
  login: string;
  githubToken: string | null;
}

const isLocal = (environment: AppEnvironment) => environment.ENVIRONMENT === 'local';

export function githubUrls(environment: AppEnvironment): { api: string; web: string } {
  return {
    api:
      (isLocal(environment) && environment.GITHUB_API_URL) || 'https://api.github.com',
    web: (isLocal(environment) && environment.GITHUB_WEB_URL) || 'https://github.com',
  };
}

export function repositoryFor(environment: AppEnvironment): GalleryRepository {
  return new GalleryRepository(environment.DB, environment.PHOTOS_BASE_URL);
}

export function photoStoreFor(
  environment: AppEnvironment,
  identity: AdminIdentity,
): GitHubPhotoStore {
  if (!identity.githubToken) {
    throw new ApiError(503, 'Lokálně bez GitHub tokenu nelze fotografie ukládat.');
  }
  return new GitHubPhotoStore({
    apiUrl: githubUrls(environment).api,
    repository: environment.PHOTOS_REPOSITORY,
    token: identity.githubToken,
  });
}

/** Složka, do které prostředí ukládá fotografie galerie. */
export function photoFolder(environment: AppEnvironment, folderKey: string): string {
  return environment.PHOTOS_FOLDER
    ? `${environment.PHOTOS_FOLDER}/${folderKey}`
    : folderKey;
}

/**
 * Smazání souborů z úložiště. Testovací databáze začíná s fotografiemi ostrého webu,
 * soubory mimo složku prostředí proto zůstanou a zmizí jen z databáze.
 */
export function fileDeletions(
  environment: AppEnvironment,
  paths: readonly string[],
): FileChange[] {
  return paths
    .filter((path) => path.startsWith(photoFolder(environment, '')))
    .map((path) => ({ path: repositoryPath(path), sha: null }));
}

/** V repozitáři jsou nasazované soubory ve složce public/. */
export function repositoryPath(path: string): string {
  return `public/${path}`;
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ApiError(400, 'Požadavek neobsahuje platná data JSON.');
  }
}

export function routeParam(context: PagesFunctionContext, name: string): string {
  const value = context.params?.[name];
  if (typeof value !== 'string' || !value) {
    throw new ApiError(400, 'Neplatná adresa požadavku.');
  }
  return value;
}

export async function withApiErrors(
  action: () => Promise<Response>,
): Promise<Response> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof ApiError) {
      return jsonResponse({ error: error.message }, error.status);
    }
    console.error(error);
    return jsonResponse({ error: 'Nastala chyba při zpracování požadavku.' }, 500);
  }
}

export function isAllowedAdmin(environment: AppEnvironment, githubId: number): boolean {
  return (environment.ADMIN_GITHUB_IDS ?? '')
    .split(',')
    .map((id) => id.trim())
    .includes(String(githubId));
}

function assertSameOrigin(request: Request): void {
  if (request.method === 'GET' || request.method === 'HEAD') return;
  if (request.headers.get('Origin') !== new URL(request.url).origin) {
    throw new ApiError(403, 'Požadavek nepřišel z administrace webu.');
  }
}

export async function authenticateAdmin(
  context: PagesFunctionContext,
): Promise<AdminIdentity> {
  const { env, request } = context;
  assertSameOrigin(request);
  if (isLocal(env) && env.LOCAL_AUTH_BYPASS === 'true') {
    return { login: 'lokální vývoj', githubToken: env.LOCAL_GITHUB_TOKEN ?? null };
  }
  const sessionToken = readCookie(request, SESSION_COOKIE);
  const session =
    sessionToken &&
    (await findSession(env.DB, sessionToken, Math.floor(Date.now() / 1000)));
  // Seznam se ověřuje při každém požadavku, odebrání účtu tak platí okamžitě.
  if (!session || !isAllowedAdmin(env, session.githubId)) {
    throw new ApiError(401, 'Nejste přihlášeni nebo přihlášení vypršelo.');
  }
  return session;
}

/** Obal pro administrační adresy: ověří přihlášení a převede chyby na JSON. */
export function adminHandler(
  action: (context: PagesFunctionContext, identity: AdminIdentity) => Promise<unknown>,
): (context: PagesFunctionContext) => Promise<Response> {
  return (context) =>
    withApiErrors(async () =>
      jsonResponse(await action(context, await authenticateAdmin(context))),
    );
}
