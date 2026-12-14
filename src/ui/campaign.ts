/**
 * Campaign progress: which missions this browser has won. It is a fact about
 * the player, not about a world, so it is kept apart from the saved games and
 * outlives every one of them. By mission key, so that reordering the campaign
 * loses nothing. The menu opens each campaign's missions in order; a
 * ?mission= address opens any of them.
 */
import {createSignal} from 'solid-js';
import {stashGet, stashSet} from '../app/stash';
import {accountKey} from '../net/activeAccount';
import {onOtherTab, queueMission} from '../net/syncStore';
import type {MissionDef} from '../sim/defs/missions';

/** Where a guest's progress is kept; an account's is under its prefix. */
export const CAMPAIGN_KEY = 'sengoku-campaign';

/** Bumped when missions arrive from elsewhere (a sync, a guest's progress
 * kept, another tab), so that a menu already showing them shows them won. */
const [arrived, setArrived] = createSignal(0);

/** Every mission this page has written to the progress. The progress is
 * one list, read and written back, so two tabs writing at once can each
 * drop the other's newest mission; the tab whose mission was dropped hears
 * the other's write, and writes it back. Progress only grows, so this
 * settles at once. A list removed altogether (the store cleared) is left
 * so, and what was written before it is forgotten. */
const writtenHere = new Set<string>();

onOtherTab(CAMPAIGN_KEY, () => {
  const stored = missionsAt(accountKey(CAMPAIGN_KEY));
  if (stored.size === 0) writtenHere.clear();
  else add([...writtenHere].filter(k => !stored.has(k)));
  setArrived(n => n + 1);
});

/** The missions won kept under `key`. Storage that is missing, denied or
 * edited by hand reads as a campaign not begun. */
export function missionsAt(key: string): ReadonlySet<string> {
  try {
    const raw: unknown = JSON.parse(stashGet('local', key) ?? '[]');
    return new Set(
      Array.isArray(raw)
        ? raw.filter((k): k is string => typeof k === 'string')
        : [],
    );
  } catch {
    return new Set();
  }
}

/** The keys of the missions won, by this page's player. */
export function completedMissions(): ReadonlySet<string> {
  arrived();
  return missionsAt(accountKey(CAMPAIGN_KEY));
}

/** Add missions won to this page's progress; answers those that were new. */
function add(keys: Iterable<string>): string[] {
  const done = completedMissions();
  const added = [...new Set(keys)].filter(k => !done.has(k));
  if (added.length) {
    stashSet(
      'local',
      accountKey(CAMPAIGN_KEY),
      JSON.stringify([...done, ...added]),
    );
    for (const k of added) writtenHere.add(k);
  }
  return added;
}

/** A mission won here; a signed-in player's first win of it is also owed
 * to their account. Called on every word from a won match, so a mission
 * already won costs nothing. */
export function markMissionComplete(key: string): void {
  if (add([key]).length) queueMission(key);
}

/** Missions won elsewhere (the account's, or the guest's progress kept):
 * a union, so nothing won is ever lost. Answers those that were new. */
export function mergeMissions(keys: Iterable<string>): string[] {
  const added = add(keys);
  if (added.length) setArrived(n => n + 1);
  return added;
}

export interface CampaignRow {
  /** The mission's id, which its address names. */
  id: number;
  /** Its place in its campaign, from 1. */
  chapter: number;
  name: string;
  tagline: string;
  done: boolean;
  /** The menu offers it: the first, any already won, and the one after a
   * won one. */
  open: boolean;
}

/** One campaign's missions, in its order, with the ids they go by. */
export function campaignRows(
  missions: readonly {id: number; def: MissionDef}[],
  completed: ReadonlySet<string>,
): CampaignRow[] {
  return missions.map(({id, def}, at) => {
    const done = completed.has(def.key);
    return {
      id,
      chapter: at + 1,
      name: def.name,
      tagline: def.tagline,
      done,
      open: done || at === 0 || completed.has(missions[at - 1]!.def.key),
    };
  });
}
