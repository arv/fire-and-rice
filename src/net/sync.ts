/**
 * Settings and campaign progress, mirrored to a signed-in player's account
 * (docs/login.md, "Syncing"). The local copy stays the one the game reads
 * and writes; this only carries it to the server and back.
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
 * server's session is another account (another tab signed in or out), it
 * refuses, and this page stops syncing and reloads as whoever is signed in
 * now. A guest never syncs.
 */
import {
  ACCOUNT_HEADER,
  isSettingKey,
  type CampaignBody,
  type SettingsBody,
} from '../protocol/sync';
import {mergeMissions} from '../ui/campaign';
import {activeAccount, activeAccountId} from './activeAccount';
import {
  dirtySettings,
  missionTaken,
  onLocalChange,
  queuedMissions,
  readSetting,
  settingPulled,
  settingTaken,
} from './syncStore';

/** How long changes must pause before they are sent: a slider dragged is
 * one write, not fifty. */
export const SYNC_AFTER_MS = 2000;

/** How a sync went. `stopped`: the server named another account, or none,
 * and this page syncs no more. */
export type SyncResult = 'done' | 'failed' | 'stopped';

/** The server will not take this, now or ever (a key it does not know, a
 * value too large): sending it again would fail again. */
const REFUSED = new Set([400, 404, 413]);

class Stop extends Error {}
class Retry extends Error {}

/** Send one request as `account`'s store. Throws Stop where the session is
 * not that account, Retry where the request did not get through. */
async function ask(
  account: string,
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set(ACCOUNT_HEADER, account);
  let res: Response;
  try {
    res = await fetch(url, {...init, headers});
  } catch {
    throw new Retry();
  }
  if (res.status === 409 || res.status === 401) throw new Stop();
  if (!res.ok && !REFUSED.has(res.status)) throw new Retry();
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
  for (const key of dirtySettings()) {
    if (!isSettingKey(key)) {
      settingTaken(key, null);
      continue;
    }
    const value = readSetting(key);
    if (value !== null) {
      await ask(account, `/api/settings/${encodeURIComponent(key)}`, {
        method: 'PUT',
        headers: {'content-type': 'application/json'},
        body: value,
      });
    }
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
}

let stopped = false;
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
        await syncAs(account);
      } while (again);
      return 'done';
    } catch (err) {
      if (!(err instanceof Stop)) return 'failed';
      stopped = true;
      location.reload();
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
 * whenever the device comes back online. Where the server could not be
 * asked, it asks again when the device is next online. Answers how to stop.
 */
export function startSync(): () => void {
  if (activeAccountId() === null) return () => {};
  let started = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = (): void => {
    if (!started) return;
    clearTimeout(timer);
    timer = setTimeout(() => void syncNow(), SYNC_AFTER_MS);
  };
  const confirm = (): void => {
    activeAccount().then(
      me => {
        if (!me?.signedIn) return;
        started = true;
        void syncNow();
      },
      () => {
        // Not known yet: the next time online asks again.
      },
    );
  };
  const online = (): void => {
    if (started) void syncNow();
    else confirm();
  };
  const unwatch = onLocalChange(later);
  addEventListener('online', online);
  confirm();
  return () => {
    unwatch();
    removeEventListener('online', online);
    clearTimeout(timer);
  };
}
