/**
 * A ford for the dev town: the nth ford of its map (fords.ts), with people
 * walking across it along the bridge's line, as the sim has them cross, so
 * that the bridge and the water can be looked at. `ford=0` in the scene's
 * address; `lanes=` is how far from the bridge's line each walker crosses,
 * in tiles along the river.
 */
import {NO_GOOD} from '../../sim/defs/goods.ts';
import * as Pile from '../../sim/ids/pileIdEnum.ts';
import * as U from '../../sim/ids/unitTypeIdEnum.ts';
import {findFords, type Ford} from '../fords.ts';
import type {FakeUnit, Town} from '../town.ts';

type End = NonNullable<FakeUnit['route']>['ends'][0];

/** How far past the causeway's ends a way starts and ends, on the banks. */
const BEYOND = 1.5;
const POINT = 0.5;

export function fordOf(town: Town, nth: number): Ford | null {
  return findFords(town.map)[nth] ?? null;
}

/** Put walkers on the ford, each crossing along its own line. */
export function crossTheFord(
  town: Town,
  ford: Ford,
  lanes: readonly number[],
): void {
  // Nothing is carried or fetched here: the way's ends name a building, as
  // every way's do.
  const hq = [...town.buildings.values()].find(b => b.owner === 0);
  if (!hq) return;
  const end = (x: number, y: number): End => ({
    b: hq,
    pile: Pile.outputs,
    x,
    y,
  });
  let id = Math.max(0, ...town.units.map(u => u.id)) + 1;
  for (const [n, lane] of lanes.entries()) {
    const xs: number[] = [];
    const ys: number[] = [];
    const rightXs: number[] = [];
    const rightYs: number[] = [];
    const at: number[] = [];
    const reach = ford.length / 2 + BEYOND;
    const points = Math.round((reach * 2) / POINT);
    for (let i = 0; i <= points; i++) {
      const s = -reach + i * POINT;
      xs.push(ford.x + ford.along.x * lane + ford.across.x * s);
      ys.push(ford.y + ford.along.y * lane + ford.across.y * s);
      rightXs.push(-ford.across.y);
      rightYs.push(ford.across.x);
      at.push(i * POINT);
    }
    const length = points * POINT;
    town.units.push({
      id: id++,
      kind: U.settler,
      owner: 0,
      role: 'carrier',
      route: {
        xs,
        ys,
        rightXs,
        rightYs,
        at,
        length,
        good: NO_GOOD as never,
        faces: [0, 128],
        ends: [end(xs[0]!, ys[0]!), end(xs.at(-1)!, ys.at(-1)!)],
      },
      s: (n * length) / lanes.length,
      speed: 1,
      wait: 0,
      doing: 0,
      aside: 0,
      x: xs[0]!,
      y: ys[0]!,
      lane: 0,
      good: NO_GOOD,
      count: 0,
    } satisfies FakeUnit);
  }
}
