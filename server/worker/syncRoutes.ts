/**
 * Settings and campaign progress (docs/login.md, "Syncing", step 2):
 *
 *   GET /api/settings          every setting the account has
 *   PUT /api/settings/:key     one setting, now the newest
 *   GET /api/campaign          every mission won, on any device
 *   PUT /api/campaign/:mission one more mission won
 *
 * Each needs a session, and an X-Account header naming the account whose
 * local store the request came from: a request from another account's
 * store is refused (409), so a tab that missed an account switch can never
 * write one account's data under another's session. The check and the
 * write are the same request. Only then is what was asked for checked:
 * keys and missions come from the lists in src/protocol/sync.ts and a
 * value is at most SETTING_MAX_BYTES of JSON; anything else is refused
 * before D1 is written. The time a row keeps is the server's, never the
 * device's.
 */
import {
  ACCOUNT_HEADER,
  SETTING_MAX_BYTES,
  isMissionKey,
  isSettingKey,
  type CampaignBody,
  type SettingsBody,
} from '../../src/protocol/sync.ts';
import {
  SESSION_COOKIE,
  readCookie,
  readSession,
  sessionCookie,
  type Session,
} from './session.ts';

const SETTING_PATH = /^\/api\/settings\/([^/]+)$/;
const MISSION_PATH = /^\/api\/campaign\/([^/]+)$/;

/** An answer, never cached, with the session cookie again where using the
 * session renewed it. No body is 204. */
export function reply(
  request: Request,
  session: Session | null,
  status: number,
  body?: unknown,
): Response {
  const headers = replyHeaders(request, session);
  return body === undefined
    ? new Response(null, {status, headers})
    : Response.json(body, {status, headers});
}

/** What every answer to a signed-in request carries: no caching, and the
 * session's cookie again where this request renewed it. */
export function replyHeaders(
  request: Request,
  session: Session | null,
): Headers {
  const headers = new Headers({'cache-control': 'no-store'});
  if (session?.renewed)
    headers.append(
      'set-cookie',
      sessionCookie(readCookie(request, SESSION_COOKIE)!),
    );
  return headers;
}

/** A path segment as written, or null where it does not decode. */
function segment(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

/** The body as text, or null past `max` bytes. A declared Content-Length
 * past it is refused before a byte is read (a browser declares one for
 * every body it sends here); an undeclared length is counted as it
 * streams, so a body is refused at most a chunk past `max`. */
async function cappedText(
  request: Request,
  max: number,
): Promise<string | null> {
  const declared = request.headers.get('content-length');
  if (declared !== null && !(Number(declared) <= max)) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder('utf-8', {fatal: true, ignoreBOM: false}).decode(
    bytes,
  );
}

/** Who asks, for a route that syncs an account's data: the session, and
 * how to answer under it; or the refusal, where there is no session (401)
 * or the request came from another account's store (409). Who asks comes
 * first: to them, nothing is said about what was asked for. */
export async function syncAccount(
  request: Request,
  db: D1Database,
  now: number,
): Promise<
  | {session: Session; json: (status: number, body?: unknown) => Response}
  | Response
> {
  const session = await readSession(db, request, now);
  if (!session) return reply(request, null, 401, {error: 'not signed in'});
  const json = (status: number, body?: unknown): Response =>
    reply(request, session, status, body);
  if (request.headers.get(ACCOUNT_HEADER) !== session.userId)
    return json(409, {error: 'not the signed-in account'});
  return {session, json};
}

/** One of the sync routes, or null when the path is not one. */
export async function syncRoute(
  request: Request,
  db: D1Database,
  now: number,
): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  const method = request.method;
  const setting = SETTING_PATH.exec(path);
  const mission = MISSION_PATH.exec(path);
  const list = path === '/api/settings' || path === '/api/campaign';
  if (
    !(list && method === 'GET') &&
    !((setting || mission) && method === 'PUT')
  )
    return null;
  // Who asks comes first: without a session, or from another account's
  // store, nothing is said about what was asked for.
  const asker = await syncAccount(request, db, now);
  if (asker instanceof Response) return asker;
  const {session, json} = asker;
  // Then what is asked for: a key or a mission off the lists is no route.
  const name = segment((setting ?? mission)?.[1] ?? '');
  if (setting && !(name !== null && isSettingKey(name)))
    return json(404, {error: 'no such setting'});
  if (mission && !(name !== null && isMissionKey(name)))
    return json(404, {error: 'no such mission'});
  const user = session.userId;

  if (path === '/api/settings') {
    const {results} = await db
      .prepare(
        'SELECT key, value, updated_at AS updatedAt FROM settings WHERE user_id = ? ORDER BY key',
      )
      .bind(user)
      .all<SettingsBody['settings'][number]>();
    const body: SettingsBody = {settings: results};
    return json(200, body);
  }
  if (path === '/api/campaign') {
    const {results} = await db
      .prepare(
        'SELECT mission, done_at AS doneAt FROM campaign WHERE user_id = ? ORDER BY mission',
      )
      .bind(user)
      .all<CampaignBody['missions'][number]>();
    const body: CampaignBody = {missions: results};
    return json(200, body);
  }
  if (setting) {
    let text: string | null;
    try {
      text = await cappedText(request, SETTING_MAX_BYTES);
    } catch {
      return json(400, {error: 'not JSON'});
    }
    if (text === null) return json(413, {error: 'too large'});
    try {
      JSON.parse(text);
    } catch {
      return json(400, {error: 'not JSON'});
    }
    // The newest write wins: by the server's clock, as it arrives. One that
    // arrived earlier but commits later (it was slow to send its body) is
    // not the newest, and leaves the row as it is.
    await db
      .prepare(
        `INSERT INTO settings (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
         WHERE excluded.updated_at >= settings.updated_at`,
      )
      .bind(user, name, text, now)
      .run();
    return json(204);
  }
  // A mission won is won for good: a second win keeps the first's time.
  await db
    .prepare(
      'INSERT INTO campaign (user_id, mission, done_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
    )
    .bind(user, name, now)
    .run();
  return json(204);
}
