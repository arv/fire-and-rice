/**
 * Which sound the sim's news makes (sim/events.ts), and which buildings have
 * appeared or gone since the last frame.
 */
import type {BuildingSnap} from '../protocol/messages.ts';
import {EVERYONE, type GameEvent} from '../sim/events.ts';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as Event from '../sim/ids/eventKindEnum.ts';
import type {EntityId, Owner} from '../sim/ids/types.ts';
import type {SoundId} from './sounds.ts';
import type {Point} from './spatial.ts';

export interface NewsCue {
  id: SoundId;
  /** Where it happened, if anywhere: the sound leans that way. */
  at?: Point;
}

/** The sound one piece of news makes for a seat, or null for none. */
export function newsCue(event: GameEvent, viewer: Owner): NewsCue | null {
  if (event.playerId !== EVERYONE && event.playerId !== viewer) return null;
  switch (event.kind) {
    case Event.underAttack:
      return {id: 'attack', at: event};
    case Event.buildingCompleted:
      return {id: 'completed', at: event};
    case Event.buildingDestroyed:
      // The fall itself is heard where it stood; this is the alarm.
      return event.demolished ? null : {id: 'lost', at: event};
    case Event.buildingIdle:
    case Event.goodsNotCollected:
    case Event.foodSpoiled:
      return {id: 'stuck', at: event};
    case Event.stipendsUnpaid:
      return {id: 'stuck'};
    case Event.famine:
      return {id: 'famine'};
    case Event.typhoonWarning:
      return {id: 'typhoon', at: event};
    case Event.policyAvailable:
    case Event.submissionOffered:
    // A line of a mission's story: somebody has come with word.
    case Event.story:
      return {id: 'offer'};
    case Event.tierUnlocked:
      return {id: 'tier'};
    case Event.teaCeremony:
      return {id: 'ceremony', at: event};
    case Event.prestigeCountdown:
      return {id: 'bell'};
    case Event.playerDefeated:
      // A seat's own fall is heard as defeat.
      return {id: event.loser === viewer ? 'defeat' : 'rivalOut'};
    case Event.matchOver:
      return {id: event.winner === viewer ? 'victory' : 'defeat'};
    case Event.seasonChanged:
    case Event.harvestTally:
      return {id: 'season'};
    default:
      return null;
  }
}

export interface BuildingChanges {
  /** The seat's own sites that are new. */
  placed: BuildingSnap[];
  /** Buildings, anyone's, that are no longer there. */
  gone: BuildingSnap[];
}

export class BuildingWatch {
  #known: Map<EntityId, BuildingSnap>;

  constructor(buildings: ReadonlyMap<EntityId, BuildingSnap>) {
    this.#known = new Map(buildings);
  }

  changes(
    buildings: ReadonlyMap<EntityId, BuildingSnap>,
    viewer: Owner,
  ): BuildingChanges {
    const placed: BuildingSnap[] = [];
    const gone: BuildingSnap[] = [];
    for (const b of buildings.values()) {
      if (
        !this.#known.has(b.id) &&
        b.owner === viewer &&
        b.state === BuildingState.site
      ) {
        placed.push(b);
      }
    }
    for (const b of this.#known.values()) {
      if (!buildings.has(b.id)) gone.push(b);
    }
    this.#known = new Map(buildings);
    return {placed, gone};
  }
}
