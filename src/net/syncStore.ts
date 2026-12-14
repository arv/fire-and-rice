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
import type {SettingKey} from '../protocol/sync';
import {accountKey, activeAccountId} from './activeAccount';

/** The setting keys changed here and not yet taken by the server. */
const DIRTY = 'sync-dirty';
/** The missions won here and not yet taken by the server. */
const QUEUED = 'sync-missions';

function readList(key: string): string[] {
  try {
    const raw: unknown = JSON.parse(stashGet('local', accountKey(key)) ?? '[]');
    return Array.isArray(raw)
      ? raw.filter((k): k is string => typeof k === 'string')
      : [];
  } catch {
    return [];
  }
}

function writeList(key: string, list: readonly string[]): void {
  stashSet('local', accountKey(key), list.length ? JSON.stringify(list) : null);
}

function addTo(key: string, item: string): void {
  const list = readList(key);
  if (!list.includes(item)) writeList(key, [...list, item]);
}

function removeFrom(key: string, item: string): void {
  const list = readList(key);
  if (list.includes(item))
    writeList(
      key,
      list.filter(k => k !== item),
    );
}

const changeWatchers = new Set<() => void>();
const pullWatchers = new Map<string, (value: string) => void>();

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
  addTo(DIRTY, key);
  changed();
}

/** Settings changed here that the server has yet to take. */
export function dirtySettings(): string[] {
  return readList(DIRTY);
}

/** The server took `value` for `key`: the mark goes, unless the setting
 * changed again meanwhile, when that newer value is still owed. */
export function settingTaken(key: string, value: string | null): void {
  if (stashGet('local', accountKey(key)) === value) removeFrom(DIRTY, key);
}

/** A setting as the server has it, the newest write anywhere. A setting
 * changed here and not yet taken is newer, and stays. */
export function settingPulled(key: SettingKey, value: string): void {
  if (readList(DIRTY).includes(key) || readSetting(key) === value) return;
  stashSet('local', accountKey(key), value);
  pullWatchers.get(key)?.(value);
}

/** A setting brought in from the guest's copy: the player's newest write,
 * kept, shown and owed to the server. */
export function adoptSetting(key: SettingKey, value: string): void {
  writeSetting(key, value);
  pullWatchers.get(key)?.(value);
}

/** A setting from elsewhere (a pull, or the guest's copy kept): the module
 * that owns `key` shows it, as `apply` does. One per key. */
export function onSettingPulled(
  key: SettingKey,
  apply: (value: string) => void,
): void {
  pullWatchers.set(key, apply);
}

/** A mission won here: for an account, owed to the server. */
export function queueMission(mission: string): void {
  if (activeAccountId() === null) return;
  addTo(QUEUED, mission);
  changed();
}

/** Missions won here that the server has yet to take. */
export function queuedMissions(): string[] {
  return readList(QUEUED);
}

export function missionTaken(mission: string): void {
  removeFrom(QUEUED, mission);
}

/** Hear of every change owed to the server; returns what stops that. */
export function onLocalChange(watch: () => void): () => void {
  changeWatchers.add(watch);
  return () => changeWatchers.delete(watch);
}
