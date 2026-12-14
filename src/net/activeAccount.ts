/**
 * The active-account store (docs/login.md): which account this page is
 * signed in as, or none, and so where it keeps that account's data. Every
 * module that stores account data asks here for its key rather than naming
 * a fixed one.
 *
 * Signing in and signing out reload the page, so the answer is asked of
 * the server once and never changes under a module that read it. The
 * session cookie is shared by every tab, so a switch is broadcast and every
 * other open tab reloads too. A switch also clears the short-lived stores
 * (below), so a world carried across a reload never lands in the next
 * account.
 */
import type {Me} from '../protocol/account';
import {fetchMe} from './account';

/** The sessionStorage handoff of a world across a reload (a save's name,
 * or the editor's world). Short-lived: cleared on a switch. */
export const LOAD_PENDING = 'serf-load-pending';

/** The OPFS directory of the staged replay. Short-lived: cleared on a
 * switch. */
export const REPLAY_SCRATCH = 'replay-scratch';

/** Which account this browser last ran as ('' for none): how a page that
 * comes back from signing in knows it is a switch. */
const LAST_ACCOUNT = 'serf-account';

const CHANNEL = 'serf-account';

let active: Promise<Me | null> | undefined;

/**
 * Who this page is signed in as: null where the server has no accounts.
 * Rejects when the server could not say; nothing is kept of that, so the
 * next ask tries again.
 */
export function activeAccount(): Promise<Me | null> {
  if (!active) {
    const asked = fetchMe();
    active = asked;
    asked.then(noticeSwitch, () => {
      if (active === asked) active = undefined;
    });
  }
  return active;
}

/** Where this page keeps `key`: a signed-in account's data lives under its
 * own `u:<id>:` prefix, so one account never reads another's; a guest's
 * keys are bare. Null while it is not known who is signed in: account data
 * is then neither read nor written, rather than taken for a guest's. */
export async function accountKey(key: string): Promise<string | null> {
  let me: Me | null;
  try {
    me = await activeAccount();
  } catch {
    return null;
  }
  return me?.signedIn ? `u:${me.id}:${key}` : key;
}

/** The id this page runs as, '' for none. */
const idOf = (me: Me | null): string => (me?.signedIn ? me.id : '');

/** This tab is about to become `next` (an id, '' for none) and reload:
 * clear the short-lived stores and tell the other tabs. */
export function switchAccount(next: string): void {
  clearShortLived();
  write(LAST_ACCOUNT, next);
  try {
    new BroadcastChannel(CHANNEL).postMessage(next);
  } catch {
    // No channel here: the other tabs find out on their next load.
  }
}

/** Another tab switched: clear this tab's short-lived stores and reload
 * as the new account. Call once at startup; it also asks who is signed in,
 * so a page back from signing in notices it switched. Answers how to stop
 * following. */
export function followAccountSwitches(): () => void {
  void activeAccount().catch(() => undefined);
  try {
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = () => {
      clearShortLived();
      location.reload();
    };
    return () => channel.close();
  } catch {
    // No channel here.
    return () => {};
  }
}

/** A page that comes back from signing in (Google's round trip) runs as an
 * account other than the last one: that is a switch too. */
function noticeSwitch(me: Me | null): void {
  const now = idOf(me);
  const last = read(LAST_ACCOUNT);
  if (last === now) return;
  if (last === null) write(LAST_ACCOUNT, now);
  else switchAccount(now);
}

function clearShortLived(): void {
  try {
    sessionStorage.removeItem(LOAD_PENDING);
  } catch {
    // Storage denied: there is nothing in it.
  }
  void navigator.storage
    ?.getDirectory()
    .then(root => root.removeEntry(REPLAY_SCRATCH, {recursive: true}))
    .catch(() => undefined);
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Denied: the switch is then noticed by nobody after a reload, which
    // only costs the other tabs their reload.
  }
}
