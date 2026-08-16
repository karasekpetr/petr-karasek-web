import { galleryManifest } from '../../src/generated/gallery-manifest';
import {
  AccessAuthenticationError,
  type AccessEnvironment,
  validateAccessRequest,
} from './access-auth';
import type { D1Database } from './d1';
import { GalleryValidationError } from './gallery-domain';
import { GalleryRepository } from './gallery-repository';

export interface GalleryEnvironment extends AccessEnvironment {
  GALLERY_DB: D1Database;
}

export interface PagesFunctionContext {
  request: Request;
  env: GalleryEnvironment;
  params?: Record<string, string | string[]>;
}

export function repositoryFor(environment: GalleryEnvironment): GalleryRepository {
  return new GalleryRepository(environment.GALLERY_DB, galleryManifest);
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new GalleryValidationError('Požadavek neobsahuje platná data JSON.');
  }
}

export function routeParam(context: PagesFunctionContext, name: string): string {
  const value = context.params?.[name];
  if (typeof value !== 'string' || !value) {
    throw new GalleryValidationError('Neplatná adresa požadavku.');
  }
  return value;
}

export async function withApiErrors(
  action: () => Promise<Response>,
): Promise<Response> {
  try {
    return await action();
  } catch (error) {
    if (
      error instanceof GalleryValidationError ||
      error instanceof AccessAuthenticationError
    ) {
      return jsonResponse({ error: error.message }, error.status);
    }
    return jsonResponse({ error: 'Nastala chyba při zpracování požadavku.' }, 500);
  }
}

export async function authenticateAdmin(context: PagesFunctionContext): Promise<void> {
  await validateAccessRequest(context.request, context.env);
}
