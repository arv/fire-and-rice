/** What the headless match tools (tools/ai, tools/campaign) share: their
 * options, and how they write a match down. */
import {buildingDef} from '../../src/sim/defs/buildings.ts';
import {goodDef, goodEntries} from '../../src/sim/defs/goods.ts';
import {TICKS_PER_SECOND} from '../../src/sim/defs/time.ts';
import * as State from '../../src/sim/ids/buildingStateEnum.ts';
import type {World} from '../../src/sim/world.ts';

/** Ticks to a minute. */
export const MINUTE = TICKS_PER_SECOND * 60;

/** The value after `--name` on the command line. */
export function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? undefined : process.argv[i + 1];
}

/** A tick as minutes and seconds, or `never` for none. */
export function clock(tick: number | undefined, never = 'never'): string {
  if (tick === undefined) return never;
  const seconds = Math.floor(tick / TICKS_PER_SECOND);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Counts by name, as "3 of a, 2 of b" is written here: `a 3, b 2`. */
export function listed(counts: ReadonlyMap<string, number>): string {
  return [...counts].map(([k, n]) => `${k} ${n}`).join(', ');
}

/** A seat's buildings, and what lies in them. */
export function holdings(
  world: World,
  seat: number,
): {buildings: string; stock: string} {
  const buildings = new Map<string, number>();
  const stock = new Map<string, number>();
  for (const b of world.buildings.values()) {
    if (b.owner !== seat || b.dead) continue;
    const key =
      buildingDef(b.type).key + (b.state === State.site ? ' (site)' : '');
    buildings.set(key, (buildings.get(key) ?? 0) + 1);
    for (const [good, n] of goodEntries(b.stock)) {
      const name = goodDef(good).key;
      stock.set(name, (stock.get(name) ?? 0) + n);
    }
  }
  return {buildings: listed(buildings), stock: listed(stock)};
}
