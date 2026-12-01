/**
 * The campaign. A mission is a pinned recipe (seed, seats, an authored map
 * and a checklist of objectives) that createWorldAsync builds a world from,
 * and the world remembers its mission through saves. The sim judges the
 * checklist (systems/objectives.ts) and the screen reads the same table.
 */
import type {
  BuildingTypeId,
  DifficultyId,
  GoodId,
  PlayerKind,
  TierId,
  UnitTypeId,
} from '../ids/types.ts';
import type {GoodAmounts} from './goods.ts';
import type {MapFile} from '../mapFile.ts';

/** The seat the player has in every mission. */
export const MISSION_SEAT = 0;

/**
 * What one objective asks of the player's seat. Each is read off the world as
 * it stands (or off the running totals the history keeps), so the only state
 * a mission adds is which objectives have been met: a met one stays met.
 */
export type ObjectiveGoal = (
  | /** Finished buildings of a type, standing now. */ {
      kind: 'buildings';
      building: BuildingTypeId;
      count: number;
    }
  /** In the headquarters' and the granaries' stores now. */
  | {kind: 'stored'; good: GoodId; count: number}
  /** Produced, or used up, since the mission began. */
  | {kind: 'made'; good: GoodId; count: number}
  | {kind: 'used'; good: GoodId; count: number}
  | {kind: 'population'; count: number}
  /** Soldiers alive, of one type or of any. */
  | {kind: 'soldiers'; count: number; unit?: UnitTypeId}
  | {kind: 'tier'; tier: TierId}
  /** Both permanent policies chosen. */
  | {kind: 'policies'}
  | {kind: 'prestige'; count: number}
  /** Every other seat out of the running. */
  | {kind: 'rivalsBeaten'}
) & {
  /** It cannot be met before this tick. */
  notBefore?: number;
};

export interface MissionObjective {
  /** One line of the checklist. */
  label: string;
  /** One line of advice, shown under it until it is met. */
  advice?: string;
  goal: ObjectiveGoal;
}

/** A building that stands finished when the mission opens, by its top-left
 * tile counted from that of the player's headquarters. */
export interface PrebuiltBuilding {
  type: BuildingTypeId;
  dx: number;
  dy: number;
  /** The side its door is on; south where not said. */
  facing?: 0 | 1 | 2 | 3;
}

/** How the player's opening differs from any match's. What is not named
 * stays as defs/economy.ts has it. */
export interface MissionSetup {
  settlers?: number;
  ashigaru?: number;
  /** The whole of the headquarters' opening stock. */
  stock?: Readonly<GoodAmounts>;
  buildings?: readonly PrebuiltBuilding[];
}

export interface MissionDef {
  /** Stable word for the ?mission= URL parameter and the saved progress. */
  key: string;
  name: string;
  /** One line about it, for the campaign menu. */
  tagline: string;
  /** What the player reads before the clock starts. */
  briefing: string;
  seed: number;
  players: {kind: PlayerKind; difficulty?: DifficultyId}[];
  /** Prestige cannot win the match (WorldConfig.conquestOnly). */
  conquestOnly?: boolean;
  /** The player's seat only: the others open as in any match. */
  setup?: MissionSetup;
  /** Loads the authored map, as its own chunk. */
  loadMap: () => Promise<MapFile>;
  /** All of them, met at one time or another, win the mission. With none,
   * the match is decided as any other is. */
  objectives: readonly MissionObjective[];
}

/** Indexed by mission id, which is also the campaign's order. */
export const MISSION_DEFS: readonly MissionDef[] = [];

export function missionDef(id: number): MissionDef | undefined {
  return MISSION_DEFS[id];
}

export function parseMissionId(raw: unknown): number | undefined {
  const at = MISSION_DEFS.findIndex(d => d.key === raw);
  return at < 0 ? undefined : at;
}
