/**
 * The player's account, as the start screen sees it (docs/login.md): asked
 * of the server that served the page, whose session cookie it is. A server
 * without accounts (the Node server, Vite's dev server) answers /api/me
 * with something that is not one, and then there is simply no sign-in.
 */
import type {Me, NameCheck, SignedUp} from '../protocol/account';

/** Who is signed in, or null where this server has no accounts. */
export async function fetchMe(): Promise<Me | null> {
  try {
    const res = await fetch('/api/me', {headers: {accept: 'application/json'}});
    if (!res.ok || !res.headers.get('content-type')?.includes('json'))
      return null;
    const me = (await res.json()) as Partial<Me>;
    return typeof me.signedIn === 'boolean' ? (me as Me) : null;
  } catch {
    return null;
  }
}

/** This page's place on the site: where to come back to. */
export function herePath(): string {
  return location.pathname + location.search + location.hash;
}

/** Off to Google, coming back to this page. */
export function signIn(): void {
  location.assign(`/auth/google?return=${encodeURIComponent(herePath())}`);
}

/** End the session. Answers whether the server did: only then is the
 * player signed out. */
export async function signOut(): Promise<boolean> {
  try {
    return (await fetch('/auth/logout', {method: 'POST'})).ok;
  } catch {
    return false;
  }
}

/** Whether a name is free, as the server says. */
export async function lookUpName(
  name: string,
  signal?: AbortSignal,
): Promise<NameCheck | null> {
  const res = await fetch(
    `/api/names/${encodeURIComponent(name)}`,
    signal ? {signal} : {},
  );
  return res.ok ? ((await res.json()) as NameCheck) : null;
}

/** What naming answered: the name now held (and, for a sign-up, where to
 * land), or why not. */
export type Named =
  | {ok: true; name: string; returnTo?: string}
  | {ok: false; check: NameCheck | null};

async function sendName(
  url: string,
  method: 'POST' | 'PUT',
  name: string,
): Promise<Named> {
  const res = await fetch(url, {
    method,
    headers: {'content-type': 'application/json'},
    body: JSON.stringify({name}),
  });
  const body = (await res.json().catch(() => null)) as
    | Me
    | SignedUp
    | NameCheck
    | {error: string}
    | null;
  if (res.ok && body && 'signedIn' in body && body.signedIn) {
    return 'returnTo' in body
      ? {ok: true, name: body.name, returnTo: body.returnTo}
      : {ok: true, name: body.name};
  }
  return {ok: false, check: body && 'status' in body ? body : null};
}

/** Finish a first sign-in with this name: the account is made now. */
export function signUp(name: string): Promise<Named> {
  return sendName('/api/signup', 'POST', name);
}

/** Change the signed-in player's name. */
export function rename(name: string): Promise<Named> {
  return sendName('/api/me/name', 'PUT', name);
}
