/**
 * The active-account store (docs/login.md): which account this page runs
 * as, or none, and so where it keeps that account's data. Every module that
 * stores account data asks here for its key rather than naming a fixed one.
 *
 * The account is kept in localStorage (`active-account`) and read as this
 * module loads, so a module that reads its data as it loads already has
 * the right key: anything that imports this is evaluated after it. The
 * server's /api/me then confirms it; where it disagrees (a session that
 * expired, a sign-in through Google), the page takes the server's word and
 * reloads.
 *
 * Signing in and signing out reload the page, so the account never changes
 * under a module that read it. The session cookie is shared by every tab,
 * so a switch is broadcast and every other open tab reloads too. A switch
 * also clears the short-lived stores (below), so a world carried across a
 * reload never lands in the next account.
 */
import type {Me} from '../protocol/account';
import {fetchMe} from './account';

/** The sessionStorage handoff of a world across a reload (a save's name,
 * or the editor's world). Short-lived: cleared on a switch. */
export const LOAD_PENDING = 'serf-load-pending';

/** The OPFS directory of the staged replay. Short-lived: cleared on a
 * switch. */
export const REPLAY_SCRATCH = 'replay-scratch';

/** The account this browser runs as: its user id, absent for a guest. */
const ACTIVE = 'active-account';

const CHANNEL = 'active-account';

/** This page's end of the switch channel, opened once: the same one tells
 * the other tabs and hears them, because a channel never hears its own
 * messages, and the tab that switches reloads (or navigates) on its own.
 * Null where there is no BroadcastChannel. */
let channel: BroadcastChannel | null | undefined;

function switchChannel(): BroadcastChannel | null {
  if (channel === undefined) {
    try {
      channel = new BroadcastChannel(CHANNEL);
    } catch {
      channel = null;
    }
  }
  return channel;
}

/** Whose data this page reads and writes: a user id, null for a guest. */
const activeId: string | null = read(ACTIVE);

/** The account this page runs as, as it loaded: a user id, null for a
 * guest. */
export function activeAccountId(): string | null {
  return activeId;
}

/** Where this page keeps `key`: a signed-in account's data lives under its
 * own `u:<id>:` prefix, so one account never reads another's; a guest's
 * keys are bare. */
export function accountKey(key: string): string {
  return activeId === null ? key : `u:${activeId}:${key}`;
}

/** Where this page keeps the OPFS directory `dir`: a signed-in account's
 * under u/<id>/, a guest's at the root, as before accounts. */
export function accountDir(dir: string): readonly string[] {
  return activeId === null ? [dir] : ['u', activeId, dir];
}

let confirmed: Promise<Me | null> | undefined;

/**
 * Who the server says is signed in: null where it has no accounts. Where
 * that is not the account this page runs as, the page switches to it and
 * reloads, and this never settles. Rejects when the server could not say;
 * the page then goes on as it is, and the next ask tries again.
 */
export function activeAccount(): Promise<Me | null> {
  if (!confirmed) {
    const asked = fetchMe().then(async me => {
      const id = me?.signedIn ? me.id : null;
      if (id !== activeId && (await switchAccount(id))) {
        location.reload();
        return new Promise<never>(() => {});
      }
      return me;
    });
    confirmed = asked;
    asked.catch(() => {
      if (confirmed === asked) confirmed = undefined;
    });
  }
  return confirmed;
}

/**
 * This tab is about to become `next` (a user id, null for a guest) and
 * reload: clear the short-lived stores, note the account and tell the
 * other tabs. Answers whether the account was noted, which is when a reload
 * comes back as it: where storage is denied it cannot be, and a page that
 * reloaded for it would reload forever.
 */
export async function switchAccount(next: string | null): Promise<boolean> {
  await clearShortLived();
  try {
    if (next === null) localStorage.removeItem(ACTIVE);
    else localStorage.setItem(ACTIVE, next);
  } catch {
    // Denied: checked below.
  }
  if (read(ACTIVE) !== next) return false;
  try {
    switchChannel()?.postMessage(next);
  } catch {
    // No channel here: the other tabs find out when they next ask the
    // server.
  }
  return true;
}

/** Another tab switched: clear this tab's short-lived stores and reload
 * as the new account. Call once at startup. Answers how to stop
 * following. */
export function followAccountSwitches(): () => void {
  const heard = switchChannel();
  // No channel here: nothing to follow.
  if (!heard) return () => {};
  const follow = (): void => {
    void clearShortLived().then(() => location.reload());
  };
  heard.addEventListener('message', follow);
  return () => heard.removeEventListener('message', follow);
}

/** Clear the stores no account may inherit: before a switch, and before
 * leaving to sign in, since the page that comes back may run as the last
 * account until the server says otherwise. */
export async function clearShortLived(): Promise<void> {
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
