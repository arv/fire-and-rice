/**
 * The session cookie and what is kept of it (docs/login.md). The cookie
 * holds a random token; D1 holds only its SHA-256, so a copy of the
 * database signs nobody in.
 */

export const SESSION_COOKIE = '__Host-session';

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long a session lasts unused. */
export const SESSION_MS = 90 * DAY_MS;
/** A session is pushed back out to SESSION_MS when used, at most this
 * often: not a write on every request. */
const RENEW_AFTER_MS = DAY_MS;

/** Bytes as unpadded base64url. */
export function base64url(bytes: Uint8Array): string {
  // Not toBase64: Node, which runs the tests, has it only from 25.
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

/** A fresh secret: 32 random bytes, as base64url. */
export function randomToken(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

/** The SHA-256 of a token, in hex: what D1 keeps. */
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(token),
  );
  return Array.from(new Uint8Array(digest), b =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

/** One cookie off a request's Cookie header. */
export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq !== -1 && part.slice(0, eq).trim() === name)
      return part.slice(eq + 1).trim();
  }
  return null;
}

/** A Set-Cookie value for a `__Host-` cookie: Secure, the whole site, no
 * Domain. Lax, so it comes along on a top-level navigation back from
 * Google and on the relay's socket, and on no cross-site POST. A
 * `maxAgeS` of 0 deletes it. */
export function hostCookie(
  name: string,
  value: string,
  maxAgeS: number,
): string {
  return `${name}=${value}; Max-Age=${maxAgeS}; Path=/; HttpOnly; Secure; SameSite=Lax`;
}

export function sessionCookie(token: string): string {
  return hostCookie(SESSION_COOKIE, token, SESSION_MS / 1000);
}

export function clearSessionCookie(): string {
  return hostCookie(SESSION_COOKIE, '', 0);
}

/** Start a session for a user. Answers the cookie's token. */
export async function createSession(
  db: D1Database,
  userId: string,
  now: number,
): Promise<string> {
  const token = randomToken();
  await db
    .prepare(
      'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    )
    .bind(await hashToken(token), userId, now, now + SESSION_MS)
    .run();
  return token;
}

export interface Session {
  userId: string;
  name: string;
  /** The version of the user's picture (avatar.ts), or null for none. */
  avatar: string | null;
  /** The SHA-256 of the cookie's token: the session's key. */
  tokenHash: string;
  /** When it runs out, unless renewed. */
  expiresMs: number;
  /** The session was pushed back out: send the cookie again, so the
   * browser's copy lasts as long. */
  renewed: boolean;
}

/**
 * The live session the request's cookie names, or null. An expired one is
 * deleted. With `renew`, a session last renewed a day or more ago is
 * pushed back out to SESSION_MS.
 */
export async function readSession(
  db: D1Database,
  request: Request,
  now: number,
  renew = true,
): Promise<Session | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const hash = await hashToken(token);
  const row = await db
    .prepare(
      `SELECT s.user_id AS userId, s.expires_at AS expiresAt, u.display_name AS name,
              a.hash AS avatar
       FROM sessions s JOIN users u ON u.id = s.user_id
       LEFT JOIN avatars a ON a.user_id = s.user_id
       WHERE s.token_hash = ?`,
    )
    .bind(hash)
    .first<{
      userId: string;
      expiresAt: number;
      name: string;
      avatar: string | null;
    }>();
  if (!row) return null;
  if (row.expiresAt <= now) {
    await deleteSession(db, hash);
    return null;
  }
  const renewed = renew && row.expiresAt - now <= SESSION_MS - RENEW_AFTER_MS;
  if (renewed) {
    await db
      .prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?')
      .bind(now + SESSION_MS, hash)
      .run();
  }
  return {
    userId: row.userId,
    name: row.name,
    avatar: row.avatar,
    tokenHash: hash,
    expiresMs: renewed ? now + SESSION_MS : row.expiresAt,
    renewed,
  };
}

/** End a session. */
export async function deleteSession(
  db: D1Database,
  tokenHash: string,
): Promise<void> {
  await db
    .prepare('DELETE FROM sessions WHERE token_hash = ?')
    .bind(tokenHash)
    .run();
}
