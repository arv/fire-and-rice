import {describe, expect, it} from 'vitest';
import {spawnSettlers, village} from '../debug/scenario.ts';
import {TICKS_PER_SECOND} from '../defs/time.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {tickWorld} from '../tick.ts';
import {placeBuilding, spawnUnit, type World} from '../world.ts';
import {isFreeHauler} from './logisticsJobs.ts';
import {isWalking, tileOf} from './movement.ts';

const MINUTE = 20 * 60;

function runFor(world: World, ticks: number): void {
  for (let t = 0; t < ticks; t++) tickWorld(world, []);
}

/** Where each idle carrier stands, by id. */
function standing(world: World): Map<number, string> {
  const out = new Map<number, string>();
  for (const u of world.units.values()) {
    if (!isFreeHauler(world, u) || isWalking(u)) continue;
    out.set(u.id, `${u.x.toFixed(2)},${u.y.toFixed(2)}`);
  }
  return out;
}

function crowded(spots: Map<number, string>): string[] {
  const seen = new Map<string, number>();
  for (const s of spots.values()) seen.set(s, (seen.get(s) ?? 0) + 1);
  return [...seen].filter(([, n]) => n > 1).map(([s]) => s);
}

describe('idle carriers stand apart', () => {
  it('give each of many carriers round one store a place of its own', () => {
    const {world} = village(60);
    runFor(world, 2 * MINUTE);
    const spots = standing(world);
    expect(spots.size).toBe(60);
    expect(crowded(spots)).toEqual([]);
  });

  it('share no spot between two stores close together', () => {
    const v = village(70);
    placeBuilding(v.world, BuildingTypeId.granary, 0, v.at.x + 6, v.at.y, {
      built: true,
    });
    runFor(v.world, 2 * MINUTE);
    const spots = standing(v.world);
    expect(spots.size).toBe(70);
    expect(crowded(spots)).toEqual([]);
  });

  it('leaves those settled where they are as others come and go', () => {
    const v = village(40);
    const {world} = v;
    runFor(world, 2 * MINUTE);
    const before = standing(world);
    spawnSettlers(world, 0, v.at.x + 1, v.at.y + 5, 15);
    const gone = [...world.units.values()][3]!;
    world.units.delete(gone.id);
    before.delete(gone.id);
    runFor(world, 2 * MINUTE);
    const after = standing(world);
    for (const [id, at] of before) expect(after.get(id), `unit ${id}`).toBe(at);
    expect(crowded(after)).toEqual([]);
  });

  it('never stacks a few hundred, even past the spots there are', () => {
    const {world} = village(300);
    runFor(world, 3 * MINUTE);
    // Somebody who has just arrived stands on another until the next time
    // places are given out, once a second: nobody stays so.
    const before = standing(world);
    runFor(world, TICKS_PER_SECOND + 1);
    const still = [...standing(world)].filter(
      ([id, at]) => before.get(id) === at,
    );
    expect(still.length).toBeGreaterThan(100);
    expect(crowded(new Map(still))).toEqual([]);
    void tileOf;
    void spawnUnit;
    void UnitTypeId;
  });
});
