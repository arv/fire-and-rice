/**
 * Where the seat's carriers crowd, for the minimap's traffic overlay: for
 * each tile, how many of them have been on it, on average, over about the
 * last minute. Walking straight through leaves a faint trace; a doorway or a
 * narrow way many use, where they pile up, a hot one.
 *
 * The screen keeps it from the unit rows it already has, so it starts empty
 * after a load and builds up within a minute. It runs on the match's clock:
 * a pause freezes it and a faster game fills it faster.
 */
import {auxByte, type SlotCopy} from '../protocol/sabLayout';
import {tileCount, tileIdx} from '../shared/grid';
import {seconds} from '../sim/defs/time';
import type {Owner} from '../sim/ids/types';
import * as UnitTypeId from '../sim/ids/unitTypeIdEnum.ts';

/** After this long, what a tile showed counts half. */
export const HEAT_HALF_LIFE = seconds(40);
/** How often the carriers are counted. */
const EVERY_TICKS = seconds(0.5);

export class TrafficHeat {
  readonly heat: Float32Array;
  readonly #size: number;
  #tick = -1;
  #viewer: Owner = -1;

  constructor(map: {size: number}) {
    this.#size = map.size;
    this.heat = new Float32Array(tileCount(map.size));
  }

  /** Take in where the seat's carriers stand now, if it is time to. */
  add(units: SlotCopy, viewer: Owner, tick: number): void {
    if (viewer !== this.#viewer) {
      // A replay watched as somebody else: these are not its carriers.
      this.#viewer = viewer;
      this.#tick = -1;
      this.heat.fill(0);
    }
    const since = this.#tick < 0 ? EVERY_TICKS : tick - this.#tick;
    if (since >= 0 && since < EVERY_TICKS) return;
    this.#tick = tick;
    // A clock that went back is another match's.
    const keep = since < 0 ? 0 : 0.5 ** (since / HEAT_HALF_LIFE);
    const {heat} = this;
    for (let i = 0; i < heat.length; i++) heat[i]! *= keep;
    const weight = 1 - keep;
    for (let i = 0; i < units.count; i++) {
      if (auxByte(units, i, 'owner') !== viewer) continue;
      if (auxByte(units, i, 'hpPct') === 0) continue;
      const kind = auxByte(units, i, 'kind');
      if (kind !== UnitTypeId.settler && kind !== UnitTypeId.packHorse) {
        continue;
      }
      const at = tileIdx(
        Math.floor(units.xs[i]!),
        Math.floor(units.ys[i]!),
        this.#size,
      );
      heat[at]! += weight;
    }
  }
}
