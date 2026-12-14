/**
 * The player's picture (docs/login.md, "The picture"): Google's, copied
 * into D1 at each sign-in and served from this site at /api/me/avatar.
 * The page is cross-origin isolated, so a picture hot-linked from Google
 * could be refused, and it would tell Google of every visit to the menu.
 * No picture, or none to be had, and the page draws its own glyph.
 */
import {base64url} from './session.ts';

/** The size asked of Google, in pixels: twice the button's, for sharp
 * screens. */
const AVATAR_PX = 96;
/** The most bytes a picture may have. A 96px JPEG is a few KB. */
export const AVATAR_MAX_BYTES = 32 * 1024;
/** How long Google may take to send it, before signing in goes on
 * without. */
const AVATAR_TIMEOUT_MS = 3000;
/** What is kept: kinds any browser draws, none that can run a script. */
const AVATAR_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export interface Avatar {
  type: string;
  bytes: Uint8Array;
}

/**
 * Where to fetch a picture Google named, at AVATAR_PX: only an https
 * address on Google's picture host, or none. Google's picture addresses
 * end in their size options (`=s96-c`), which are replaced.
 */
export function avatarSource(picture: string | undefined): string | null {
  if (picture === undefined) return null;
  let url: URL;
  try {
    url = new URL(picture);
  } catch {
    return null;
  }
  if (
    url.protocol !== 'https:' ||
    url.port !== '' ||
    url.username !== '' ||
    url.password !== '' ||
    !url.hostname.endsWith('.googleusercontent.com')
  )
    return null;
  // An older address names a file (`.../photo.jpg`), which takes no size
  // options: it is fetched as it is.
  if (!/\.\w+$/.test(url.pathname))
    url.pathname = `${url.pathname.replace(/=[\w-]*$/, '')}=s${AVATAR_PX}-c`;
  url.search = '';
  url.hash = '';
  return url.href;
}

/** The picture at `source`, or null for anything but a small image that
 * arrived in time. */
export async function fetchAvatar(
  source: string,
  fetchFn: typeof fetch = fetch,
): Promise<Avatar | null> {
  const signal = AbortSignal.timeout(AVATAR_TIMEOUT_MS);
  try {
    // A redirect is not followed: it could lead off Google's picture host.
    const res = await fetchFn(source, {
      signal,
      redirect: 'manual',
      headers: {accept: 'image/*'},
    });
    // Media types are case-insensitive: kept and served in lower case.
    const type = res.headers
      .get('content-type')
      ?.split(';')[0]!
      .trim()
      .toLowerCase();
    const declared = Number(res.headers.get('content-length') ?? 0);
    if (
      !res.ok ||
      !res.body ||
      type === undefined ||
      !AVATAR_TYPES.has(type) ||
      declared > AVATAR_MAX_BYTES
    ) {
      await res.body?.cancel();
      return null;
    }
    // Counted as it comes: a length header may be missing or wrong.
    const bytes = new Uint8Array(AVATAR_MAX_BYTES);
    let size = 0;
    const reader = res.body.getReader();
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      if (size + value.length > AVATAR_MAX_BYTES) {
        await reader.cancel();
        return null;
      }
      bytes.set(value, size);
      size += value.length;
    }
    return size === 0 ? null : {type, bytes: bytes.slice(0, size)};
  } catch {
    return null;
  }
}

async function hashOf(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return base64url(new Uint8Array(digest).subarray(0, 12));
}

/**
 * Bring a user's picture up to date with what Google says at sign-in: no
 * picture, and theirs is deleted; a new one replaces it. One that cannot
 * be had this time (an address not on Google's picture host, a fetch that
 * fails) leaves the old one, which is still theirs. Of two sign-ins
 * at once, the later one's word stands, whichever finishes last. Never
 * fails: the picture is not worth a sign-in.
 */
export async function refreshAvatar(
  db: D1Database,
  userId: string,
  picture: string | undefined,
  now: number,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  try {
    if (picture === undefined) {
      await db
        .prepare('DELETE FROM avatars WHERE user_id = ? AND updated_at <= ?')
        .bind(userId, now)
        .run();
      return;
    }
    const source = avatarSource(picture);
    const avatar = source === null ? null : await fetchAvatar(source, fetchFn);
    if (!avatar) {
      console.log('[auth] picture not fetched; the old one, if any, stays');
      return;
    }
    await db
      .prepare(
        `INSERT INTO avatars (user_id, type, data, hash, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT (user_id) DO UPDATE SET
           type = ?2, data = ?3, hash = ?4, updated_at = ?5
         WHERE updated_at <= ?5`,
      )
      .bind(
        userId,
        avatar.type,
        btoa(String.fromCharCode(...avatar.bytes)),
        await hashOf(avatar.bytes),
        now,
      )
      .run();
  } catch (err) {
    console.log(`[auth] picture not stored: ${String(err)}`);
  }
}

/** Where the page finds a user's picture: named by its bytes, so a new
 * picture is a new address and the page loads it afresh. */
export function avatarPath(hash: string): string {
  return `/api/me/avatar?v=${hash}`;
}

/**
 * GET /api/me/avatar for this user: the picture, or 404. Only from this
 * site (Cross-Origin-Resource-Policy). The browser may keep a copy but
 * must ask before each use (`no-cache`), and the asking takes the session:
 * a copy left behind by a signed-out player is never shown, since the
 * server answers that browser 401. A copy that is still current costs
 * only a 304, matched on its ETag, the hash of its bytes.
 */
export async function avatarResponse(
  db: D1Database,
  userId: string,
  ifNoneMatch: string | null,
): Promise<Response> {
  const row = await db
    .prepare('SELECT type, data, hash FROM avatars WHERE user_id = ?')
    .bind(userId)
    .first<{type: string; data: string; hash: string}>();
  if (!row) {
    return new Response(null, {
      status: 404,
      headers: {'cache-control': 'no-store'},
    });
  }
  const etag = `"${row.hash}"`;
  const headers = {
    'etag': etag,
    'cache-control': 'private, no-cache',
    'cross-origin-resource-policy': 'same-origin',
    'x-content-type-options': 'nosniff',
  };
  const held = ifNoneMatch?.split(',').map(t => t.trim().replace(/^W\//, ''));
  if (held?.includes(etag) || held?.includes('*'))
    return new Response(null, {status: 304, headers});
  const bytes = Uint8Array.from(atob(row.data), c => c.charCodeAt(0));
  return new Response(bytes, {
    headers: {...headers, 'content-type': row.type},
  });
}
