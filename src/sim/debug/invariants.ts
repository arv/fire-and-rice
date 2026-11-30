/**
 * Consistency checks run in dev builds every second and by the smoke test.
 * A violation is a sim bug. Task 1B adds the logistics ones — reservations,
 * carrier-to-job links and the goods ledger — where silent leaks deadlock an
 * economy.
 */
import {tileCount, tileIdx} from '../../shared/grid.ts';
import {buildingDef} from '../defs/buildings.ts';
import {goodEntries} from '../defs/goods.ts';
import {footprintOf, forEachFootprintTile} from '../footprint.ts';
import {recomputeTileBlocked} from '../map.ts';
import {isDead, type World} from '../world.ts';

export interface InvariantReport {
  tick: number;
  violations: string[];
}

export function checkInvariants(world: World): InvariantReport {
  const violations: string[] = [];
  const {map} = world;
  const claimed = new Map<number, number>();

  for (const [key, b] of world.buildings) {
    const name = `building ${b.id} ${buildingDef(b.type).key}`;
    if (key !== b.id) violations.push(`${name}: filed under ${key}`);
    if (b.id >= world.nextId) violations.push(`${name}: id not yet issued`);
    if (b.dead) continue;
    forEachFootprintTile(footprintOf(b), (x, y) => {
      const idx = tileIdx(x, y, map.size);
      claimed.set(idx, b.id);
      if (map.buildingAt[idx] !== b.id) {
        violations.push(`${name}: tile ${x},${y} not claimed`);
      }
    });
    for (const pile of [b.needs, b.inputs, b.outputs, b.stock]) {
      for (const [good, n] of goodEntries(pile)) {
        if (!(n > 0)) violations.push(`${name}: ${n} of good ${good}`);
      }
    }
  }

  const blocked = map.blocked.slice();
  for (let i = 0; i < tileCount(map.size); i++) {
    if (map.buildingAt[i] !== -1 && claimed.get(i) !== map.buildingAt[i]) {
      violations.push(`tile ${i}: claimed by nobody's ${map.buildingAt[i]}`);
    }
    recomputeTileBlocked(map, i);
    if (map.blocked[i] !== blocked[i]) {
      violations.push(`tile ${i}: blocked was stale`);
      map.blocked[i] = blocked[i]!;
    }
  }

  for (const [key, u] of world.units) {
    const name = `unit ${u.id}`;
    if (key !== u.id) violations.push(`${name}: filed under ${key}`);
    if (u.id >= world.nextId) violations.push(`${name}: id not yet issued`);
    if (world.buildings.has(u.id)) {
      violations.push(`${name}: shares its id with a building`);
    }
    if (isDead(u) || u.inside) continue;
    const x = Math.floor(u.x);
    const y = Math.floor(u.y);
    if (!(x >= 0 && y >= 0 && x < map.size && y < map.size)) {
      violations.push(`${name}: off the map at ${u.x},${u.y}`);
    } else if (map.blocked[tileIdx(x, y, map.size)]) {
      violations.push(`${name}: standing in a blocked tile ${x},${y}`);
    }
    if ((u.carryGood === 0) !== (u.carryCount === 0)) {
      violations.push(`${name}: carries ${u.carryCount} of ${u.carryGood}`);
    }
  }
  return {tick: world.tick, violations};
}
