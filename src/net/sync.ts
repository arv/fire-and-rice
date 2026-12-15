/**
 * Settings, campaign progress, saved games and replays, mirrored to a
 * signed-in player's account (docs/login.md, "Syncing"). The local copy
 * stays the one the game reads and writes; this only carries it to the
 * server and back. Saved games and replays, which are files, are copied by
 * fileSync.ts as the last part of each sync.
 *
 * Each sync pushes first, then pulls. It sends every setting changed here
 * and every mission won here that the server has yet to take (syncStore.ts
 * keeps those marks), clearing a mark only once the server takes it. Only
 * when everything owed has gone does it ask for the account's settings and
 * progress and apply them: a setting the server has is the newest write
 * anywhere, unless it changed here since; missions are a union. So a change
 * made offline is never undone by the pull that follows it.
 *
 * Every request names the account whose local store it came from. Where the
 * server's session is another account (another tab signed in), it refuses
 * (409), and this page stops syncing and reloads as whoever is signed in
 * now. Where there is no session any more (401), it stops too, and the page
 * reloads as the guest once that loses nothing (startSync). A guest never
 * syncs.
 */
import {replayShelf} from '../app/replayStore';
import {saveShelf} from '../app/saveStore';
import {
  ACCOUNT_HEADER,
  isSettingKey,
  type CampaignBody,
  type SettingsBody,
} from '../protocol/sync';
import {mergeMissions} from '../ui/campaign';
import {activeAccount, activeAccountId} from './activeAccount';
import type {Shelf} from './fileIndex';
import {fetchCloudFile, syncFiles, type Fetched} from './fileSync';
import {
  dirtySettings,
  missionTaken,
  onLocalChange,
  queuedMissions,
  settingPulled,
  settingTaken,
} from './syncStore';

/** How long changes must pause before they are sent: a slider dragged is
 * one write, not fifty. */
export const SYNC_AFTER_MS = 2000;

/** How long after a failed sync the next is tried, doubling with each
 * failure in a row up to RETRY_MAX_MS: a server down for a minute is not
 * asked fifty times, and one back up is not waited on for long. */
export const RETRY_FIRST_MS = 5000;
export const RETRY_MAX_MS = 5 * 60_000;

/** How a sync went. `stopped`: the server named another account, or none,
 * and this page syncs no more. */
export type SyncResult = 'done' | 'failed' | 'stopped';

/** The server will not take this, now or ever (a key it does not know, a
 * value too large): sending it again would fail again. */
const REFUSED = new Set([400, 404, 413]);

class Stop extends Error {}
/** The session is gone (401), not another account's. */
class SignedOut extends Stop {}
class Retry extends Error {}

/** Send one request as `account`'s store. Throws SignedOut where there is
 * no session, Stop where it is another account's, Retry where the request
 * did not get through or failed with a status not in `accept`. */
async function ask(
  account: string,
  url: string,
  init: RequestInit = {},
  accept: ReadonlySet<number> = REFUSED,
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set(ACCOUNT_HEADER, account);
  let res: Response;
  try {
    res = await fetch(url, {...init, headers});
  } catch {
    throw new Retry();
  }
  if (res.status === 401) throw new SignedOut();
  if (res.status === 409) throw new Stop();
  if (!res.ok && !accept.has(res.status)) throw new Retry();
  return res;
}

/** A listing of `account`'s. A refusal is no listing: unlike a push the
 * server will never take, it is tried again on the next sync. */
async function pull<T>(account: string, url: string): Promise<T> {
  const res = await ask(account, url);
  if (!res.ok) throw new Retry();
  return (await res.json()) as T;
}

/** Push everything owed, then pull and apply. */
async function syncAs(account: string): Promise<void> {
  for (const {key, value} of dirtySettings()) {
    await ask(account, `/api/settings/${encodeURIComponent(key)}`, {
      method: 'PUT',
      headers: {'content-type': 'application/json'},
      body: value,
    });
    settingTaken(key, value);
  }
  for (const mission of queuedMissions()) {
    await ask(account, `/api/campaign/${encodeURIComponent(mission)}`, {
      method: 'PUT',
    });
    missionTaken(mission);
  }
  const settings = await pull<SettingsBody>(account, '/api/settings');
  const campaign = await pull<CampaignBody>(account, '/api/campaign');
  for (const {key, value} of settings.settings)
    if (isSettingKey(key)) settingPulled(key, value);
  mergeMissions(campaign.missions.map(m => m.mission));
  await syncFiles(
    (url, init, accept) => ask(account, url, init, accept),
    [saveShelf, replayShelf],
  );
}

/** Bring the account's file `id` of `shelf`, which a sync noted and this
 * device lacks, here to open it (fileSync.ts). A guest's page, or one
 * that stopped syncing, has none to fetch. */
export function fetchFromAccount(shelf: Shelf, id: string): Promise<Fetched> {
  const account = activeAccountId();
  if (stopped || account === null) return Promise.resolve({fault: 'failed'});
  return fetchCloudFile(
    (url, init, accept) => ask(account, url, init, accept),
    shelf,
    id,
  );
}

/** Run `sync` while no other tab of this browser syncs `account`: two
 * tabs pushing one setting at once could reach the server out of order,
 * and the older value win. */
function oneTabAtATime(
  account: string,
  sync: () => Promise<void>,
): Promise<void> {
  return navigator.locks.request(`sync:${account}`, sync);
}

let stopped = false;
/** What a signed-out sync does: by default reload, as the guest. */
let onSignedOut = (): void => location.reload();
let running: Promise<SyncResult> | null = null;
let again = false;

/** Sync this page's account once, or, while a sync runs, once more after
 * it. A guest's page has nothing to sync. */
export function syncNow(): Promise<SyncResult> {
  const account = activeAccountId();
  if (stopped || account === null) return Promise.resolve('stopped');
  if (running) {
    again = true;
    return running;
  }
  const run = async (): Promise<SyncResult> => {
    try {
      do {
        again = false;
        await oneTabAtATime(account, () => syncAs(account));
      } while (again);
      return 'done';
    } catch (err) {
      if (!(err instanceof Stop)) return 'failed';
      stopped = true;
      if (err instanceof SignedOut) onSignedOut();
      else location.reload();
      return 'stopped';
    } finally {
      running = null;
    }
  };
  running = run();
  return running;
}

/**
 * Keep this page's account in sync, once the server confirms it is the one
 * signed in: now, after every local change (once changes pause), and
 * whenever the device comes back online. Where a sync fails, it is tried
 * again later, waiting longer after each failure in a row. Answers how to
 * stop.
 *
 * Where the server says no one is signed in any more, syncing stops and
 * `signedOut` runs in place of the reload: the page may hold what a reload
 * would lose (a match), and so reload when it no longer does. What changed
 * meanwhile stays owed to the account, for when it signs in again.
 */
export function startSync(opts: {signedOut?: () => void} = {}): () => void {
  if (activeAccountId() === null) return () => {};
  if (opts.signedOut) onSignedOut = opts.signedOut;
  let started = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retryIn = RETRY_FIRST_MS;
  let ended = false;
  /** The last sync whose outcome was counted: a sync asked for while one
   * runs joins it, and its one outcome must count once. */
  let counted: Promise<SyncResult> | undefined;
  const sync = (): void => {
    const run = syncNow();
    void run.then(result => {
      if (ended || run === counted) return;
      counted = run;
      clearTimeout(retryTimer);
      if (result !== 'failed') {
        retryIn = RETRY_FIRST_MS;
        return;
      }
      retryTimer = setTimeout(sync, retryIn);
      retryIn = Math.min(retryIn * 2, RETRY_MAX_MS);
    });
  };
  const later = (): void => {
    if (!started) return;
    clearTimeout(timer);
    timer = setTimeout(sync, SYNC_AFTER_MS);
  };
  const confirm = (): void => {
    activeAccount().then(
      me => {
        // Not once stopped while /api/me was asked. And only as the
        // account this page runs as: where the server names another and
        // the page could not switch to it, a sync would be refused,
        // reload, and be refused again, forever.
        if (ended || !me?.signedIn || me.id !== activeAccountId()) return;
        started = true;
        sync();
      },
      () => {
        // Not known yet: the next time online asks again.
      },
    );
  };
  const online = (): void => {
    if (started) sync();
    else confirm();
  };
  const unwatch = onLocalChange(later);
  addEventListener('online', online);
  confirm();
  return () => {
    ended = true;
    unwatch();
    removeEventListener('online', online);
    clearTimeout(timer);
    clearTimeout(retryTimer);
  };
}
