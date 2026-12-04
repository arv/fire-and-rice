/**
 * What the people in view are heard doing, read off the published unit rows:
 * the work of those at it, each at its own pace, blows from those fighting, a
 * shot when a matchlock's powder goes down, and a fall when somebody dies.
 * The sim says nothing of any of this and is asked nothing.
 */
import {auxByte, type SlotCopy} from '../protocol/sabLayout.ts';
import {unitDef} from '../sim/defs/units.ts';
import * as Job from '../sim/ids/professionIdEnum.ts';
import type {
  EntityId,
  Owner,
  ProfessionId,
  UnitTypeId,
} from '../sim/ids/types.ts';
import * as UnitAction from '../sim/ids/unitActionEnum.ts';
import * as Unit from '../sim/ids/unitTypeIdEnum.ts';
import type {SoundId} from './sounds.ts';
import {place, type Listener, type Placed} from './spatial.ts';

export interface Cue extends Placed {
  id: SoundId;
}

/** A trade's sound and the seconds between two of them. */
const WORK: Partial<Record<ProfessionId, readonly [SoundId, number]>> = {
  // The woodcutter's and the miner's swing is about as long as the work clip.
  [Job.woodcutter]: ['chop', 1.1],
  [Job.quarryWorker]: ['pick', 1.1],
  [Job.builder]: ['hammer', 0.9],
  [Job.forester]: ['dig', 2.2],
  [Job.digger]: ['dig', 1.8],
  [Job.farmer]: ['rustle', 1.7],
  [Job.teaFarmer]: ['rustle', 2],
  [Job.fisher]: ['splash', 3.5],
  [Job.smith]: ['anvil', 1.3],
  [Job.swordsmith]: ['anvil', 1.5],
  [Job.merchant]: ['coins', 4],
};

/**
 * The trades whose work the view draws blow by blow, and says when each
 * lands (`beat`): they are heard then, and not while walking up to it.
 */
const DRAWN: ReadonlySet<ProfessionId> = new Set([
  Job.woodcutter,
  Job.quarryWorker,
  Job.forester,
  Job.digger,
]);

/** Seconds between a fighter's blows. */
const BLOW = 1.2;

interface Held {
  action: number;
  ammo: number;
  /** When its next work stroke or blow is due, in seconds; -1 for none. */
  due: number;
  /** Its work as the view last counted it; undefined while not drawn at it. */
  beat?: number;
  seen: number;
}

export interface CueContext {
  /** Seconds, on any steady clock. */
  now: number;
  listener: Listener;
  viewer: Owner;
  /** Whether the seat sees this ground now. */
  sees(x: number, y: number): boolean;
  /**
   * Cycles of work the view has drawn somebody do, a whole number as each is
   * to be heard; undefined for one it does not draw at such work. Without
   * it every trade is heard at its own pace.
   */
  beat?(id: EntityId): number | undefined;
}

export class UnitCues {
  #held = new Map<EntityId, Held>();
  #scan = 0;
  #random: () => number;

  constructor(random: () => number = Math.random) {
    this.#random = random;
  }

  /** The sounds due since the last call, the loudest first. */
  scan(units: SlotCopy, context: CueContext): Cue[] {
    const {now, listener, viewer} = context;
    this.#scan++;
    const cues: Cue[] = [];
    for (let i = 0; i < units.count; i++) {
      const id = units.ids[i]!;
      const action = auxByte(units, i, 'action');
      const ammo = auxByte(units, i, 'ammo');
      let held = this.#held.get(id);
      const known = held !== undefined;
      if (!held) {
        held = {action, ammo, due: -1, seen: 0};
        this.#held.set(id, held);
      }
      const was = held.action;
      const powder = held.ammo;
      held.action = action;
      held.ammo = ammo;
      held.seen = this.#scan;
      const kind = auxByte(units, i, 'kind') as UnitTypeId;
      const died = known && action === UnitAction.dead && was !== action;
      // Powder is only ever spent by a shot, or handed in by the living.
      const fired = known && kind === Unit.musketeer && ammo < powder && !died;
      const busy = action === UnitAction.work || action === UnitAction.fight;
      if (!busy) {
        held.due = -1;
        held.beat = undefined;
      }
      if (!busy && !died && !fired) continue;

      const profession = auxByte(units, i, 'profession') as ProfessionId;
      let repeat: readonly [SoundId, number] | undefined;
      if (action === UnitAction.work) {
        repeat = WORK[profession];
      } else if (action === UnitAction.fight && unitDef(kind).soldier) {
        // A musketeer with powder is heard by its shots.
        if (kind !== Unit.musketeer || ammo === 0) {
          repeat = [kind === Unit.samurai ? 'sword' : 'spear', BLOW];
        }
      }
      let stroke: SoundId | undefined;
      if (
        repeat &&
        context.beat &&
        action === UnitAction.work &&
        DRAWN.has(profession)
      ) {
        const beat = context.beat(id);
        if (
          beat !== undefined &&
          held.beat !== undefined &&
          Math.floor(beat) > Math.floor(held.beat)
        ) {
          stroke = repeat[0];
        }
        held.beat = beat;
      } else if (repeat) {
        const [sound, period] = repeat;
        if (held.due < 0) {
          // Somewhere in its first stroke, so that a crew is not in step.
          held.due = now + this.#random() * period;
        } else if (now >= held.due) {
          stroke = sound;
          const next = period * (0.92 + this.#random() * 0.16);
          // After a gap (a hidden page, a pause) it starts over.
          held.due = now - held.due > period ? now + next : held.due + next;
        }
      }
      if (!stroke && !died && !fired) continue;

      const x = units.xs[i]!;
      const y = units.ys[i]!;
      const heard = place(listener, {x, y});
      if (!heard) continue;
      if (auxByte(units, i, 'owner') !== viewer && !context.sees(x, y)) {
        continue;
      }
      if (stroke) cues.push({id: stroke, ...heard});
      if (fired) cues.push({id: 'musket', ...heard});
      if (died) cues.push({id: 'fall', ...heard});
    }
    // Those who have gone are forgotten, so that an id reused is a stranger.
    for (const [id, held] of this.#held) {
      if (held.seen !== this.#scan) this.#held.delete(id);
    }
    return cues.sort((a, z) => z.gain - a.gain);
  }
}
