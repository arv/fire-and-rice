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
 * Settles only once a switch it reveals has cleared the short-lived
 * stores, so a page that waits for it never reads the last account's.
 * Rejects when the server could not say; nothing is kept of that, so the
 * next ask tries again.
 */
export function activeAccount(): Promise<Me | null> {
  if (!active) {
    const asked = fetchMe().then(async me => {
      await noticeSwitch(me);
      return me;
    });
    active = asked;
    asked.catch(() => {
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
 * clear the short-lived stores and tell the other tabs. Settles once they
 * are cleared, which is when the reload may go. */
export async function switchAccount(next: string): Promise<void> {
  await clearShortLived();
  write(LAST_ACCOUNT, next);
  try {
    new BroadcastChannel(CHANNEL).postMessage(next);
  } catch {
    // No channel here: the other tabs find out on their next load.
  }
}

/** Another tab switched: clear this tab's short-lived stores and reload
 * as the new account. Call once at startup. (A page back from signing in
 * notices its own switch in activeAccount.) Answers how to stop
 * following. */
export function followAccountSwitches(): () => void {
  try {
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = () => {
      void clearShortLived().then(() => location.reload());
    };
    return () => channel.close();
  } catch {
    // No channel here.
    return () => {};
  }
}

/** A page that comes back from signing in (Google's round trip) runs as an
 * account other than the last one: that is a switch too. With no record
 * of the last one (a first visit, or storage cleared or denied), a guest
 * has nobody's stores to fear, but an account clears them: they may be a
 * guest's. Nothing is broadcast then, as nothing says the other tabs
 * changed; where storage is denied, every load would set them reloading
 * each other. */
async function noticeSwitch(me: Me | null): Promise<void> {
  const now = idOf(me);
  const last = read(LAST_ACCOUNT);
  if (last === now) return;
  if (last !== null) return switchAccount(now);
  if (now !== '') await clearShortLived();
  write(LAST_ACCOUNT, now);
}

async function clearShortLived(): Promise<void> {
  try {
    sessionStorage.removeItem(LOAD_PENDING);
  } catch {
    // Storage denied: there is nothing in it.
  }
  try {
    const root = await navigator.storage?.getDirectory();
    await root?.removeEntry(REPLAY_SCRATCH, {recursive: true});
  } catch {
    // Not there, or no OPFS here: nothing to clear.
  }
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
