/** The menu's list of a campaign's missions, from the progress kept of them
 * (account/campaignProgress.ts). */
import type {MissionDef} from '../sim/defs/missions';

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
