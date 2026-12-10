/**
 * Campaign progress: which missions this browser has won. It is a fact about
 * the player, not about a world, so it is kept apart from the saved games and
 * outlives every one of them. By mission key, so that reordering the campaign
 * loses nothing. The menu opens each campaign's missions in order; a
 * ?mission= address opens any of them.
 */
import {stashGet, stashSet} from '../app/stash';
import type {MissionDef} from '../sim/defs/missions';

const KEY = 'sengoku-campaign';

/** The keys of the missions won. Storage that is missing, denied or edited
 * by hand reads as a campaign not begun. */
export function completedMissions(): ReadonlySet<string> {
  try {
    const raw: unknown = JSON.parse(stashGet('local', KEY) ?? '[]');
    return new Set(
      Array.isArray(raw)
        ? raw.filter((k): k is string => typeof k === 'string')
        : [],
    );
  } catch {
    return new Set();
  }
}

export function markMissionComplete(key: string): void {
  const done = completedMissions();
  if (done.has(key)) return;
  stashSet('local', KEY, JSON.stringify([...done, key]));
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
