/**
 * News the sim reports: alerts, sounds and effects hang off these. They are
 * an outbox drained once per publish, not world state — never read back by
 * a system, not saved, not hashed.
 */
import type * as E from './ids/eventKindEnum.ts';
import type {
  BuildingTypeId,
  GoodId,
  Owner,
  SeasonId,
  TierId,
} from './ids/types.ts';

/** Who the news is for: a seat, or EVERYONE. The server filters on this
 * alone. */
export const EVERYONE = -1;

interface At {
  x: number;
  y: number;
}

export type GameEvent = {playerId: Owner} & (
  | ({kind: E.underAttack} & At)
  | ({kind: E.buildingCompleted; buildingId: number} & At)
  | ({
      kind: E.buildingDestroyed;
      building: BuildingTypeId;
      /** Its owner pulled it down. */
      demolished: boolean;
    } & At)
  | ({kind: E.buildingIdle; buildingId: number; missing: GoodId | 0} & At)
  | ({kind: E.goodsNotCollected; buildingId: number} & At)
  | {kind: E.famine}
  /** `n` of a food went bad at doors since the seat was last told, the
   * last of it at (x, y) by `buildingId`. */
  | ({kind: E.foodSpoiled; good: GoodId; n: number; buildingId: number} & At)
  /** The seat's soldiers are owed `owed` whole rice. */
  | {kind: E.stipendsUnpaid; owed: number}
  /** The year's rice, told as spring comes: reaped and rotted since the
   * last tally, and on the store shelves now. */
  | {kind: E.harvestTally; reaped: number; rotted: number; stored: number}
  | ({kind: E.typhoonWarning; radius: number; atTick: number} & At)
  | {kind: E.seasonChanged; season: SeasonId}
  | {kind: E.tierUnlocked; tier: TierId}
  /** A tea house has held a ceremony. `rank` is what the samurai it raised
   * rose to, and (x, y) the building that holds him; 0 and the tea house's
   * own spot when there was nobody to raise. */
  | ({kind: E.teaCeremony; rank: number} & At)
  | {kind: E.policyAvailable}
  | {kind: E.prestigeCountdown; leader: Owner; endTick: number}
  | {kind: E.submissionOffered; from: Owner}
  | {kind: E.playerDefeated; loser: Owner}
  /** `winner` is -1 when nobody won. */
  | {kind: E.matchOver; winner: Owner}
  /** A mission's script has told a line of its story (ui/story has the
   * words, by the mission). */
  | {kind: E.story; line: number}
);
