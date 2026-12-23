/**
 * The player's account, as the start screen sees it (docs/login.md): asked
 * of the server that served the page, whose session cookie it is. A server
 * without accounts (the Node server, Vite's dev server) answers /api/me
 * with something that is not one, and then there is simply no sign-in.
 */
import {loadPage} from '../platform/router';
import type {Me, NameCheck, SignedIn, SignedUp} from '../protocol/account';

/** How long the page waits to learn who is signed in: the account control
 * and the check of the active account (activeAccount.ts) wait for it. */
const ME_TIMEOUT_MS = 5000;

/** Who is signed in, or null where this server has no accounts: it has no
 * such route (404), or answers it with something that is not one (a dev
 * server's page). Rejects when it could not be asked in time or answered
 * with any other failure, which says nothing about who is signed in. */
export async function fetchMe(): Promise<Me | null> {
  const res = await fetch('/api/me', {
    headers: {accept: 'application/json'},
    signal: AbortSignal.timeout(ME_TIMEOUT_MS),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`/api/me answered ${res.status}`);
  if (!res.headers.get('content-type')?.includes('json')) return null;
  const me = (await res.json()) as Partial<Me>;
  return typeof me.signedIn === 'boolean' ? (me as Me) : null;
}

/** This page's place on the site: where to come back to. */
export function herePath(): string {
  return location.pathname + location.search + location.hash;
}

/** Load `path` afresh, as a page signed in or out must be (see
 * activeAccount.ts): a navigation that changes only the hash would keep
 * this page, so that one reloads. */
export function landAt(path: string): void {
  const to = new URL(path, location.href);
  if (to.pathname + to.search !== location.pathname + location.search)
    loadPage(to);
  else {
    location.hash = to.hash;
    location.reload();
  }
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

/** What naming answered: who is signed in now (and, for a sign-up, where
 * to land), or why not. */
export type Named =
  | {ok: true; me: SignedIn; returnTo?: string}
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
    const {id, name, avatar} = body;
    const me: SignedIn =
      avatar === undefined
        ? {signedIn: true, id, name}
        : {signedIn: true, id, name, avatar};
    return 'returnTo' in body
      ? {ok: true, me, returnTo: body.returnTo}
      : {ok: true, me};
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
