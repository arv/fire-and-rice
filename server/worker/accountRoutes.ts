/**
 * The account routes (docs/login.md, step 1):
 *
 *   GET  /auth/google?return=/p  off to Google to sign in
 *   GET  /auth/google/callback   back from Google: a session, or a sign-up
 *   POST /api/signup             a first sign-in names itself: the account
 *   POST /auth/logout            the session ends
 *   GET  /api/me                 signed in or not, and as whom
 *   GET  /api/names/:name        free, taken or not a name
 *   PUT  /api/me/name            change the display name
 *   GET  /api/me/avatar          the player's picture, copied from Google
 *   /api/settings, /api/campaign settings and progress (syncRoutes.ts)
 *   /api/files                   saved games and replays (fileRoutes.ts)
 *
 * Every state-changing request must come from a page of this site: its
 * Origin is checked, which with the SameSite=Lax cookie leaves a forged
 * cross-site request nothing to ride on.
 */
import type {Me, NameCheck, SignedUp} from '../../src/protocol/account.ts';
import type {ConnAccount, SocketsOf} from '../src/relay.ts';
import {
  SIGNUP_COOKIE,
  SIGNUP_MS,
  cryptoRandom,
  finishSignup,
  googleUser,
  lookUpName,
  readSignup,
  renameUser,
  startSignup,
  suggestName,
  sweepSignups,
  type Random,
} from './accounts.ts';
import {avatarPath, avatarResponse, refreshAvatar} from './avatar.ts';
import {fileRoute, type FileEnv} from './fileRoutes.ts';
import {
  clearOauthCookie,
  finishGoogle,
  startGoogle,
  type GoogleClient,
} from './google.ts';
import {sameOrigin} from './origin.ts';
import {
  SESSION_COOKIE,
  clearSessionCookie,
  createSession,
  deleteSession,
  hostCookie,
  readCookie,
  readSession,
  sessionCookie,
  type Session,
} from './session.ts';
import {syncRoute} from './syncRoutes.ts';

/** What the routes need of the Worker's env (cloudflare.config.ts). */
export interface AccountEnv extends FileEnv {
  DB: D1Database;
  GOOGLE_CLIENT_ID: string;
  /** Unset until the secret is put: then nobody can sign in. */
  GOOGLE_CLIENT_SECRET?: string;
  NAME_LIMIT: RateLimit;
}

/** What the Worker hands in, and tests swap: the clock, the dice, the way
 * out to Google (its token endpoint and its pictures), and the way to the
 * relay's sockets. */
export interface AccountDeps {
  now?: number;
  random?: Random;
  fetch?: typeof fetch;
  /** Close the relay sockets of a session that has just ended (the lobby
   * object's, which reaches the rooms). */
  closeSockets?: (of: SocketsOf) => Promise<void>;
}

const NO_STORE = {'cache-control': 'no-store'};

/** What /api/me says of a signed-in player. */
function signedIn(id: string, name: string, avatar: string | null): Me {
  return avatar === null
    ? {signedIn: true, id, name}
    : {signedIn: true, id, name, avatar: avatarPath(avatar)};
}

function json(body: unknown, status = 200, cookies: string[] = []): Response {
  const headers = new Headers(NO_STORE);
  for (const c of cookies) headers.append('set-cookie', c);
  return Response.json(body, {status, headers});
}

/** A stored return path as a Location header can carry it: what is not
 * printable ASCII, percent-encoded, and nothing else changed (resolving
 * it as a URL could fold "/.//x" into "//x", another host). */
function location(path: string): string {
  return path.replace(/[^\x21-\x7e]/gu, c => encodeURIComponent(c));
}

function redirect(to: string, cookies: string[]): Response {
  const headers = new Headers({location: location(to), ...NO_STORE});
  for (const c of cookies) headers.append('set-cookie', c);
  return new Response(null, {status: 303, headers});
}

function googleClient(env: AccountEnv): GoogleClient | null {
  return env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? {clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET}
    : null;
}

/** The session cookie again, when using the session pushed it back out. */
function renewal(session: Session, request: Request): string[] {
  return session.renewed
    ? [sessionCookie(readCookie(request, SESSION_COOKIE)!)]
    : [];
}

async function readBody(request: Request): Promise<{name?: unknown} | null> {
  try {
    return (await request.json()) as {name?: unknown};
  } catch {
    return null;
  }
}

/** One of the account routes, or null when the path is not one. */
export async function accountRoute(
  request: Request,
  env: AccountEnv,
  deps: AccountDeps = {},
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!path.startsWith('/auth/') && !path.startsWith('/api/')) return null;
  const now = deps.now ?? Date.now();
  const random = deps.random ?? cryptoRandom;
  const method = request.method;
  if (method !== 'GET' && method !== 'HEAD' && !sameOrigin(request))
    return json({error: 'cross-site request'}, 403);
  const db = env.DB;

  if (path === '/auth/google' && method === 'GET') {
    const client = googleClient(env);
    if (!client) return json({error: 'sign-in is not set up here'}, 503);
    return startGoogle(request, client);
  }

  if (path === '/auth/google/callback' && method === 'GET') {
    const client = googleClient(env);
    if (!client) return json({error: 'sign-in is not set up here'}, 503);
    const done = await finishGoogle(request, client, now, deps.fetch);
    if (!done.ok) {
      console.log(`[auth] google sign-in refused: ${done.error}`);
      return redirect(done.returnTo, [clearOauthCookie()]);
    }
    await sweepSignups(db, now);
    const userId = await googleUser(db, done.sub, now);
    if (userId) {
      await refreshAvatar(db, userId, done.picture, now, deps.fetch);
      const token = await createSession(db, userId, now);
      return redirect(done.returnTo, [
        clearOauthCookie(),
        sessionCookie(token),
      ]);
    }
    // A first sign-in: no account until it has a name. The page it lands
    // on finds the sign-up through /api/me and shows the name form.
    const token = await startSignup(
      db,
      done.sub,
      done.returnTo,
      now,
      done.picture,
    );
    return redirect(done.returnTo, [
      clearOauthCookie(),
      hostCookie(SIGNUP_COOKIE, token, SIGNUP_MS / 1000),
    ]);
  }

  if (path === '/api/signup' && method === 'POST') {
    const signup = await readSignup(db, request, now);
    if (!signup) return json({error: 'no sign-up under way'}, 401);
    if (!(await env.NAME_LIMIT.limit({key: signup.tokenHash})).success)
      return json({error: 'too many tries; wait a moment'}, 429);
    const body = await readBody(request);
    if (typeof body?.name !== 'string') return json({error: 'no name'}, 400);
    const made = await finishSignup(db, signup, body.name, now, random);
    if (!made.ok)
      return json(made.check, made.check.status === 'invalid' ? 400 : 409);
    await refreshAvatar(
      db,
      made.userId,
      signup.picture ?? undefined,
      now,
      deps.fetch,
    );
    const answer: SignedUp = {
      signedIn: true,
      id: made.userId,
      name: made.name,
      returnTo: signup.returnTo,
    };
    return json(answer, 200, [
      sessionCookie(made.token),
      hostCookie(SIGNUP_COOKIE, '', 0),
    ]);
  }

  if (path === '/auth/logout' && method === 'POST') {
    const session = await readSession(db, request, now, false);
    if (session) {
      // The sockets go first: the objects remember the session as signed
      // out from then on, so none opens as it meanwhile. Only once every
      // one is closed does the row go; a sign-out that could not close
      // them all leaves the player signed in, to try again
      // (docs/login.md).
      const of = {userId: session.userId, session: session.tokenHash};
      try {
        await deps.closeSockets?.(of);
      } catch (err) {
        console.log(`[auth] sockets not closed at sign-out: ${String(err)}`);
        return json({error: 'could not sign out; try again'}, 503);
      }
      await deleteSession(db, session.tokenHash);
    }
    return new Response(null, {
      status: 204,
      headers: {'set-cookie': clearSessionCookie(), ...NO_STORE},
    });
  }

  if (path === '/api/me' && method === 'GET') {
    const session = await readSession(db, request, now);
    if (session) {
      const me = signedIn(session.userId, session.name, session.avatar);
      return json(me, 200, renewal(session, request));
    }
    const signup = await readSignup(db, request, now);
    const me: Me = {
      signedIn: false,
      canSignIn: googleClient(env) !== null,
      ...(signup
        ? {signup: {suggestion: await suggestName(db, now, random)}}
        : {}),
    };
    return json(me);
  }

  const nameMatch = /^\/api\/names\/([^/]+)$/.exec(path);
  if (nameMatch && method === 'GET') {
    // Only for a player choosing a name, and only so often: the answer
    // says that a name exists, and a list of names is not ours to give.
    const session = await readSession(db, request, now);
    const signup = session ? null : await readSignup(db, request, now);
    const asker = session?.userId ?? signup?.tokenHash;
    if (asker === undefined) return json({error: 'not signed in'}, 401);
    if (!(await env.NAME_LIMIT.limit({key: asker})).success)
      return json({error: 'too many tries; wait a moment'}, 429);
    let typed: string;
    try {
      typed = decodeURIComponent(nameMatch[1]!);
    } catch {
      return json({error: 'bad name'}, 400);
    }
    const check: NameCheck = await lookUpName(
      db,
      typed,
      now,
      random,
      session?.userId,
    );
    return json(check, 200, session ? renewal(session, request) : []);
  }

  if (path === '/api/me/name' && method === 'PUT') {
    const session = await readSession(db, request, now);
    if (!session) return json({error: 'not signed in'}, 401);
    if (!(await env.NAME_LIMIT.limit({key: session.userId})).success)
      return json({error: 'too many tries; wait a moment'}, 429);
    const cookies = renewal(session, request);
    const body = await readBody(request);
    if (typeof body?.name !== 'string')
      return json({error: 'no name'}, 400, cookies);
    const result = await renameUser(db, session.userId, body.name, now, random);
    if (result.ok) {
      const me = signedIn(session.userId, result.name, session.avatar);
      return json(me, 200, cookies);
    }
    const status = result.check.status === 'invalid' ? 400 : 409;
    return json(result.check, status, cookies);
  }

  if (path === '/api/me/avatar' && method === 'GET') {
    const session = await readSession(db, request, now, false);
    if (!session) return json({error: 'not signed in'}, 401);
    return avatarResponse(
      db,
      session.userId,
      request.headers.get('if-none-match'),
    );
  }

  return (
    (await syncRoute(request, db, now)) ??
    (await fileRoute(request, env, now)) ??
    json({error: 'no such route'}, 404)
  );
}

/** The account behind a relay socket's request, read once as the socket
 * opens. Never fails the socket: a guest, then. */
export async function relayAccount(
  request: Request,
  env: AccountEnv,
): Promise<ConnAccount | undefined> {
  try {
    const session = await readSession(env.DB, request, Date.now(), false);
    return session
      ? {
          userId: session.userId,
          session: session.tokenHash,
          name: session.name,
          expiresMs: session.expiresMs,
        }
      : undefined;
  } catch (err) {
    console.log(`[auth] session unreadable at the relay: ${String(err)}`);
    return undefined;
  }
}
