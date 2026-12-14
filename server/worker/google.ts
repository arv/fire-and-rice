/**
 * Signing in with Google (docs/login.md): the OAuth 2.0 authorization-code
 * flow with PKCE, asking for `openid profile`. What is kept of the Google
 * account is its `sub`, a stable number, and its picture (avatar.ts), and
 * nothing else: not the address, not the name, though `profile` sends the
 * name too.
 *
 * The state and the PKCE verifier wait in a short-lived cookie of their own
 * between the two legs, so the Worker keeps nothing for a sign-in that is
 * never finished.
 */
import {base64url, hostCookie, randomToken, readCookie} from './session.ts';

export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

/** Holds the state and verifier between the two legs. */
export const OAUTH_COOKIE = '__Host-oauth';
const OAUTH_COOKIE_S = 10 * 60;

export const CALLBACK_PATH = '/auth/google/callback';

export interface GoogleClient {
  clientId: string;
  clientSecret: string;
}

/** What waits in OAUTH_COOKIE. */
interface Pending {
  state: string;
  verifier: string;
  /** Where to land once signed in: a path on this site (safeReturn). */
  returnTo: string;
}

/**
 * Where to land after signing in, from GET /auth/google's `return`: a path
 * on this site, starting with one `/` and never `//` or `/\`, which a
 * browser would read as another host. Anything else is the start screen,
 * so a link can never send a freshly signed-in player away. Checked here,
 * once, and kept in the state cookie: the callback reads no return address
 * from its own query or from Referer.
 */
export function safeReturn(raw: string | null): string {
  if (raw === null || !raw.startsWith('/') || /^\/[/\\]/.test(raw)) return '/';
  // A tab or newline is dropped by URL parsing, so "/\t/evil" would be
  // "//evil": no control characters at all.
  return /\p{Cc}/u.test(raw) ? '/' : raw;
}

async function challengeOf(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(verifier),
  );
  return base64url(new Uint8Array(digest));
}

function encodePending(pending: Pending): string {
  return base64url(new TextEncoder().encode(JSON.stringify(pending)));
}

function decodePending(raw: string | null): Pending | null {
  if (!raw) return null;
  try {
    const b64 = raw.replaceAll('-', '+').replaceAll('_', '/');
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const p = JSON.parse(new TextDecoder().decode(bytes)) as Partial<Pending>;
    return typeof p.state === 'string' &&
      typeof p.verifier === 'string' &&
      typeof p.returnTo === 'string'
      ? {state: p.state, verifier: p.verifier, returnTo: safeReturn(p.returnTo)}
      : null;
  } catch {
    return null;
  }
}

/** GET /auth/google?return=/path: off to Google, with a fresh state and verifier. */
export async function startGoogle(
  request: Request,
  client: GoogleClient,
): Promise<Response> {
  const url = new URL(request.url);
  const pending: Pending = {
    state: randomToken(),
    verifier: randomToken(),
    returnTo: safeReturn(url.searchParams.get('return')),
  };
  const to = new URL(GOOGLE_AUTH_URL);
  to.search = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: url.origin + CALLBACK_PATH,
    response_type: 'code',
    // `profile` for the picture; the name it also brings is never read.
    scope: 'openid profile',
    state: pending.state,
    code_challenge: await challengeOf(pending.verifier),
    code_challenge_method: 'S256',
    // Let a player with several Google accounts pick one.
    prompt: 'select_account',
  }).toString();
  return new Response(null, {
    status: 302,
    headers: {
      'location': to.href,
      'set-cookie': hostCookie(
        OAUTH_COOKIE,
        encodePending(pending),
        OAUTH_COOKIE_S,
      ),
      'cache-control': 'no-store',
    },
  });
}

/** The claims of a JWT, unchecked: the caller checks them. */
function claimsOf(jwt: string): Record<string, unknown> | null {
  const part = jwt.split('.')[1];
  if (part === undefined) return null;
  try {
    const b64 = part.replaceAll('-', '+').replaceAll('_', '/');
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const claims: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof claims === 'object' && claims !== null
      ? (claims as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Who an ID token names: Google's `sub`, and the address of their
 * picture when Google sent one. */
export interface Identity {
  sub: string;
  picture?: string;
}

/**
 * Who an ID token names, once it is shown to be Google's, for us and
 * current. Its signature is not checked: the token came straight from
 * Google's token endpoint over TLS, which OpenID Connect accepts in its
 * place. A token that ever arrives any other way needs the signature
 * checked too. Of the rest of the token only `picture` is read.
 */
export function identityOf(
  idToken: string,
  clientId: string,
  now: number,
): Identity | {error: string} {
  const claims = claimsOf(idToken);
  if (!claims) return {error: 'unreadable id token'};
  if (!GOOGLE_ISSUERS.includes(claims.iss as string))
    return {error: 'id token from another issuer'};
  if (claims.aud !== clientId) return {error: 'id token for another client'};
  if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now)
    return {error: 'id token expired'};
  if (typeof claims.sub !== 'string' || claims.sub === '')
    return {error: 'id token names nobody'};
  return typeof claims.picture === 'string' && claims.picture !== ''
    ? {sub: claims.sub, picture: claims.picture}
    : {sub: claims.sub};
}

export type Finished =
  | ({ok: true; returnTo: string} & Identity)
  | {ok: false; error: string; returnTo: string};

/**
 * GET /auth/google/callback: check the state against the cookie, trade the
 * code (with the verifier) for tokens, and read who signed in.
 */
export async function finishGoogle(
  request: Request,
  client: GoogleClient,
  now: number,
  fetchFn: typeof fetch = fetch,
): Promise<Finished> {
  const url = new URL(request.url);
  const pending = decodePending(readCookie(request, OAUTH_COOKIE));
  const returnTo = pending?.returnTo ?? '/';
  const fail = (error: string): Finished => ({ok: false, error, returnTo});
  if (!pending) return fail('no sign-in under way');
  const state = url.searchParams.get('state');
  if (state === null || state !== pending.state) return fail('state mismatch');
  const denied = url.searchParams.get('error');
  if (denied !== null) return fail(`google said ${denied}`);
  const code = url.searchParams.get('code');
  if (!code) return fail('no code');
  let response: Response;
  try {
    response = await fetchFn(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: {'content-type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: pending.verifier,
        client_id: client.clientId,
        client_secret: client.clientSecret,
        redirect_uri: url.origin + CALLBACK_PATH,
      }).toString(),
    });
  } catch {
    return fail('token endpoint unreachable');
  }
  if (!response.ok) return fail(`token endpoint said ${response.status}`);
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return fail('token endpoint sent no json');
  }
  const idToken =
    typeof body === 'object' && body !== null && 'id_token' in body
      ? body.id_token
      : undefined;
  if (typeof idToken !== 'string') return fail('no id token');
  const who = identityOf(idToken, client.clientId, now);
  return 'error' in who ? fail(who.error) : {ok: true, ...who, returnTo};
}

/** Forget the pending sign-in. */
export function clearOauthCookie(): string {
  return hostCookie(OAUTH_COOKIE, '', 0);
}
