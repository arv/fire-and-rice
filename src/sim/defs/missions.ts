import type {DifficultyId, PlayerKind} from '../ids/types.ts';
/**
 * The campaign. The old commissions are gone; the new ones are wave 4. What
 * stays is the shape: a mission is a pinned recipe (seed, seats, an authored
 * map and a checklist) that createWorldAsync builds a world from, and the
 * world remembers its mission through saves.
 */
import type {MapFile} from '../mapFile.ts';

export interface MissionDef {
  /** Stable word for the ?mission= URL parameter. */
  key: string;
  name: string;
  seed: number;
  players: {kind: PlayerKind; difficulty?: DifficultyId}[];
  /** Loads the authored map, as its own chunk. */
  loadMap: () => Promise<MapFile>;
  /** One line per objective; the world latches each as it is met. */
  objectives: readonly string[];
}

/** Indexed by mission id. */
export const MISSION_DEFS: readonly MissionDef[] = [];

export function missionDef(id: number): MissionDef | undefined {
  return MISSION_DEFS[id];
}

export function parseMissionId(raw: unknown): number | undefined {
  const at = MISSION_DEFS.findIndex(d => d.key === raw);
  return at < 0 ? undefined : at;
}
