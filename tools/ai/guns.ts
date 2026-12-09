/**
 * What each seat does with muskets over a match: when it first holds
 * gunpowder, when it raises its first musketeer, how many it raises, and how
 * many shots they fire. Sample it once a second.
 *
 * A shot starts the reload (fireShot), at least five seconds, and nothing
 * else winds a musketeer's ability clock up; so between two samples a
 * musketeer fired if and only if its clock went up, and at most once. (Its
 * ammo would not say: a refill in the same second hides the shot.) The dead
 * are sampled too: a body stays CORPSE_TICKS (five seconds), so a musketeer
 * that fires or is raised and then dies within the second still counts.
 */
import {VOLLEY_RELOAD_DRILLED_TICKS} from '../../src/sim/defs/combat.ts';
import * as Good from '../../src/sim/ids/goodIdEnum.ts';
import * as U from '../../src/sim/ids/unitTypeIdEnum.ts';
import type {World} from '../../src/sim/world.ts';

export interface GunSeat {
  firstPowder: number | undefined;
  firstMusketeer: number | undefined;
  raised: number;
  shots: number;
}

export class GunTally {
  readonly seats: GunSeat[];
  /** Each musketeer's ability clock at the last sample. */
  readonly #clock = new Map<number, number>();
  #lastTick: number | undefined;

  constructor(seats: number) {
    this.seats = Array.from({length: seats}, () => ({
      firstPowder: undefined,
      firstMusketeer: undefined,
      raised: 0,
      shots: 0,
    }));
  }

  sample(world: World, tick: number): void {
    // Two shots between samples would show as one rise of the clock.
    if (
      this.#lastTick !== undefined &&
      tick - this.#lastTick >= VOLLEY_RELOAD_DRILLED_TICKS
    ) {
      throw new Error(`samples ${tick - this.#lastTick} ticks apart`);
    }
    this.#lastTick = tick;
    for (const u of world.units.values()) {
      if (u.kind !== U.musketeer) continue;
      const seat = this.seats[u.owner];
      if (!seat) continue;
      const before = this.#clock.get(u.id);
      if (before === undefined) {
        seat.raised++;
        seat.firstMusketeer ??= tick;
      }
      // A musketeer starts with its clock at 0.
      if (u.abilityCooldown > (before ?? 0)) seat.shots++;
      this.#clock.set(u.id, u.abilityCooldown);
    }
    for (const b of world.buildings.values()) {
      const seat = this.seats[b.owner];
      if (!seat || b.dead || seat.firstPowder !== undefined) continue;
      // At a mill's door too: the brain counts what lies there.
      const {stock, inputs, outputs} = b;
      const g = Good.gunpowder;
      if ((stock[g] ?? 0) + (inputs[g] ?? 0) + (outputs[g] ?? 0) > 0) {
        seat.firstPowder = tick;
      }
    }
  }
}
