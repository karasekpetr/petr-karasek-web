import type { D1Database } from './d1';

export interface Session {
  githubId: number;
  login: string;
  githubToken: string;
}

export const SESSION_COOKIE = '__Host-foto-session';
export const OAUTH_COOKIE = '__Host-foto-oauth';

const encoder = new TextEncoder();

export function toBase64(bytes: Uint8Array): string {
  const native = bytes as Uint8Array & { toBase64?: () => string };
  if (typeof native.toBase64 === 'function') return native.toBase64();
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomToken(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function sha256Base64Url(value: string): Promise<string> {
  return toBase64Url(
    new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))),
  );
}

async function encryptionKey(sessionToken: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    encoder.encode(sessionToken),
    'HKDF',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(),
      info: encoder.encode('foto github token'),
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get('Cookie') ?? '').split(';')) {
    const separator = part.indexOf('=');
    if (separator > 0 && part.slice(0, separator).trim() === name) {
      return part.slice(separator + 1).trim() || null;
    }
  }
  return null;
}

export function cookieHeader(name: string, value: string, maxAge: number): string {
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

/** Uloží přihlášení a vrátí tajný token pro cookie. V databázi je jen jeho otisk. */
export async function createSession(
  database: D1Database,
  session: Session,
  expiresAt: number,
  now: number,
): Promise<string> {
  const sessionToken = randomToken();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await encryptionKey(sessionToken),
    encoder.encode(session.githubToken),
  );
  await database.batch([
    database.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
    database
      .prepare(
        `INSERT INTO sessions (token_hash, github_id, login, encrypted_token, expires_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(
        await sha256Base64Url(sessionToken),
        session.githubId,
        session.login,
        `${toBase64(iv)}.${toBase64(new Uint8Array(ciphertext))}`,
        expiresAt,
      ),
  ]);
  return sessionToken;
}

export async function findSession(
  database: D1Database,
  sessionToken: string,
  now: number,
): Promise<Session | null> {
  const row = await database
    .prepare(
      `SELECT github_id, login, encrypted_token FROM sessions
       WHERE token_hash = ? AND expires_at > ?`,
    )
    .bind(await sha256Base64Url(sessionToken), now)
    .first<{ github_id: number; login: string; encrypted_token: string }>();
  if (!row) return null;
  const [iv, ciphertext] = row.encrypted_token.split('.');
  const githubToken = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(iv) },
    await encryptionKey(sessionToken),
    fromBase64(ciphertext),
  );
  return {
    githubId: row.github_id,
    login: row.login,
    githubToken: new TextDecoder().decode(githubToken),
  };
}

export async function deleteSession(
  database: D1Database,
  sessionToken: string,
): Promise<void> {
  await database
    .prepare('DELETE FROM sessions WHERE token_hash = ?')
    .bind(await sha256Base64Url(sessionToken))
    .run();
}
