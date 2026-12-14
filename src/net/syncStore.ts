/**
 * The local half of syncing (docs/login.md, "Syncing"): what a signed-in
 * player changed that the server has yet to take. The game reads and writes
 * only the local copy, so play never waits on the network; this keeps the
 * marks that say what the sync module (sync.ts) still owes the server, in
 * localStorage beside the data, so that they outlive a reload or a day
 * offline. A guest has no marks: nothing of a guest's is ever sent.
 *
 * No network here: the settings modules load it at boot.
 */
import {stashGet, stashSet} from '../app/stash';
import {
  MISSION_KEYS,
  SETTING_KEYS,
  isMissionKey,
  type SettingKey,
} from '../protocol/sync';
import {accountKey, activeAccountId} from './activeAccount';

/** A mark is a key of its own, set or removed in one write, never a list
 * read and written back: two tabs of one account marking at once cannot
 * erase each other's marks. Both lists are short and fixed. */
const DIRTY = 'sync-dirty:';
const QUEUED = 'sync-won:';

const SETTINGS = Object.values(SETTING_KEYS);

function marked(mark: string): boolean {
  return stashGet('local', accountKey(mark)) !== null;
}

function mark(mark: string, on: boolean): void {
  stashSet('local', accountKey(mark), on ? '1' : null);
}

const changeWatchers = new Set<() => void>();
const pullWatchers = new Map<string, (value: string | null) => void>();
/** By the key as localStorage has it: what follows another tab's write. */
const otherTabWatchers = new Map<string, () => void>();

/** Another tab of this browser wrote localStorage (a tab never hears its
 * own writes). `key` null is the whole store cleared. */
function heard(e: StorageEvent): void {
  let local: Storage | null = null;
  try {
    local = localStorage;
  } catch {
    // Storage denied: no tab can write it either.
  }
  if (e.storageArea !== local) return;
  for (const [key, follow] of otherTabWatchers)
    if (e.key === null || e.key === key) follow();
}

/**
 * Follow `key` in this page's store as other tabs write it. Each tab
 * holds what it read in memory, and the player can change a setting in
 * any of them: without this, a tab left open would write its old copy
 * back over a newer one, or over the account's, the next time anything
 * changed there.
 */
export function onOtherTab(key: string, follow: () => void): void {
  if (otherTabWatchers.size === 0 && typeof addEventListener === 'function')
    addEventListener('storage', heard);
  otherTabWatchers.set(accountKey(key), follow);
}

function changed(): void {
  for (const watch of changeWatchers) watch();
}

/** A setting's value in this page's store, as the JSON it is kept as. */
export function readSetting(key: SettingKey): string | null {
  return stashGet('local', accountKey(key));
}

/** The player changed a setting: keep it, and for an account mark it for
 * the server. */
export function writeSetting(key: SettingKey, value: string): void {
  stashSet('local', accountKey(key), value);
  if (activeAccountId() === null) return;
  mark(DIRTY + key, true);
  changed();
}

/** Settings changed here that the server has yet to take. */
export function dirtySettings(): SettingKey[] {
  return SETTINGS.filter(key => marked(DIRTY + key));
}

/** The server answered for `value` of `key`, taking it or refusing it for
 * good: the mark goes, unless the setting changed again meanwhile, when
 * that newer value is still owed. A refused value is then replaced by the
 * account's at the pull that follows. */
export function settingTaken(key: SettingKey, value: string | null): void {
  if (readSetting(key) === value) mark(DIRTY + key, false);
}

/** A setting as the server has it, the newest write anywhere. A setting
 * changed here and not yet taken is newer, and stays. */
export function settingPulled(key: SettingKey, value: string): void {
  if (marked(DIRTY + key) || readSetting(key) === value) return;
  stashSet('local', accountKey(key), value);
  pullWatchers.get(key)?.(value);
}

/** A setting brought in from the guest's copy: the player's newest write,
 * kept, shown and owed to the server. */
export function adoptSetting(key: SettingKey, value: string): void {
  writeSetting(key, value);
  pullWatchers.get(key)?.(value);
}

/** A setting from elsewhere (a pull, the guest's copy kept, or another
 * tab's write): the module that owns `key` shows it, as `apply` does. Null
 * is a setting removed. One per key. */
export function onSettingPulled(
  key: SettingKey,
  apply: (value: string | null) => void,
): void {
  pullWatchers.set(key, apply);
  onOtherTab(key, () => apply(readSetting(key)));
}

/** A mission won here: for an account, owed to the server. One the
 * campaign does not define is nobody's to send. */
export function queueMission(mission: string): void {
  if (activeAccountId() === null || !isMissionKey(mission)) return;
  mark(QUEUED + mission, true);
  changed();
}

/** Missions won here that the server has yet to take. */
export function queuedMissions(): string[] {
  return MISSION_KEYS.filter(mission => marked(QUEUED + mission));
}

export function missionTaken(mission: string): void {
  mark(QUEUED + mission, false);
}

/** Hear of every change owed to the server; returns what stops that. */
export function onLocalChange(watch: () => void): () => void {
  changeWatchers.add(watch);
  return () => changeWatchers.delete(watch);
}
