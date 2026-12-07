/** Whoever leads a pack horse stands beside it while the sim has him stand. */
import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {SAB_BYTES, SabReader, SabWriter} from '../protocol/sabLayout.ts';
import {snapCargo, unitRows} from '../protocol/snapshot.ts';
import {village} from '../sim/debug/scenario.ts';
import {goodEntries} from '../sim/defs/goods.ts';
import {SEASON_TICKS} from '../sim/defs/seasons.ts';
import type {Facing} from '../sim/footprint.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import * as U from '../sim/ids/unitTypeIdEnum.ts';
import {packLoad, trainsSlice} from '../sim/systems/logisticsJobs.ts';
import {isWalking} from '../sim/systems/movement.ts';
import {getSlice} from '../sim/systems/system.ts';
import {tickWorld} from '../sim/tick.ts';
import {placeBuilding, spawnUnit} from '../sim/world.ts';
import type {PeopleLayer, UnitSeen} from './art/peopleLayer.ts';
import {Fog} from './fog.ts';
import type {GoodsLayer} from './goodsLayer.ts';
import {People} from './people.ts';

/** One stop of a horse and its leader: for as long as the sim had the
 * leader stand with the horse on the rope. */
interface Stop {
  seconds: number;
  /** Goods lashed on to the horse over it, or if negative taken off. */
  loaded: number;
  /** Tiles his feet were drawn going. */
  walked: number;
  /** Turns he was drawn making round the horse. */
  round: number;
  /** Frames he was drawn walking in, after the first second. */
  restless: number;
  /** Where he was drawn at the end of it, in tiles from the horse: to its
   * right, and ahead of it. */
  right: number;
  ahead: number;
}

/**
 * The game itself, four minutes of it: logs at a woodcutter's door, a kiln
 * to build that wants them, three carriers and a pack horse, drawn at 60
 * frames a second as the match view draws it. `facing` is the way both
 * doors look, which is the way the two come up to them.
 */
function stops(facing: Facing): Stop[] {
  const {world, at} = village(3);
  // High summer: nobody is slowed by snow.
  world.tick = Math.round(SEASON_TICKS * 1.5);
  const horse = spawnUnit(world, U.packHorse, 0, at.x + 4.5, at.y + 5.5);
  const from = placeBuilding(
    world,
    BuildingTypeId.woodcutter,
    0,
    at.x - 5,
    at.y + 1,
    {built: true, facing},
  );
  from.outputs = {[Good.log]: 6};
  from.paused = true;
  placeBuilding(world, BuildingTypeId.charcoalKiln, 0, at.x + 5, at.y + 2, {
    facing,
  });

  const seen = new Map<number, UnitSeen>();
  const people = new People(world.map, new Fog(world.map.size, 0), 0, {
    group: new THREE.Group(),
    heights: () => ({bar: 0.6, middle: 0.24}),
    footing: () => null,
    begin: () => {},
    end: () => {},
    add: (unit: UnitSeen) => seen.set(unit.id, {...unit}),
  } as Partial<PeopleLayer> as PeopleLayer);
  const buffer = new ArrayBuffer(SAB_BYTES);
  const writer = new SabWriter(buffer);
  const reader = new SabReader(buffer);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().makeOrthographic(-999, 999, 999, -999, -999, 999),
  );
  const goods = {} as GoodsLayer;

  const aboard = (): number =>
    goodEntries(packLoad(world, horse.id)).reduce((n, [, c]) => n + c, 0);
  const out: Stop[] = [];
  let stop: Stop | null = null;
  let last: {x: number; z: number; bearing: number} | null = null;
  let now = 0;
  for (let tick = 0; tick < 20 * 240; tick++) {
    tickWorld(world, []);
    writer.publish(unitRows(world), world.tick);
    // The slow frame, every fifth tick, as the game's worker sends it.
    if (world.tick % 5 === 0) people.carrying(snapCargo(world));
    const train = getSlice(world, trainsSlice).get(horse.id);
    const leader = train?.joined ? world.units.get(train.leader) : undefined;
    const standing = leader !== undefined && !isWalking(leader);
    if (!standing) {
      if (stop) stop.loaded += aboard();
      stop = last = null;
    } else if (!stop) {
      stop = {
        seconds: 0,
        loaded: -aboard(),
        walked: 0,
        round: 0,
        restless: 0,
        right: 0,
        ahead: 0,
      };
      out.push(stop);
    }
    for (let f = 0; f < 3; f++) {
      now += 50 / 3;
      reader.poll(now);
      people.frame(reader, now, frustum, goods, 1, now);
      if (!stop) continue;
      const him = seen.get(leader!.id)!;
      const it = seen.get(horse.id)!;
      const bearing = Math.atan2(him.x - it.x, him.z - it.z);
      if (last) {
        stop.walked += Math.hypot(him.x - last.x, him.z - last.z);
        const turned = bearing - last.bearing;
        stop.round +=
          Math.atan2(Math.sin(turned), Math.cos(turned)) / (2 * Math.PI);
      }
      last = {x: him.x, z: him.z, bearing};
      stop.seconds += 1 / 60;
      if (stop.seconds > 1 && him.moving) stop.restless++;
      // The horse looks along (sin, cos) of its heading.
      const dx = him.x - it.x;
      const dz = him.z - it.z;
      stop.right = dz * Math.sin(it.heading) - dx * Math.cos(it.heading);
      stop.ahead = dx * Math.sin(it.heading) + dz * Math.cos(it.heading);
    }
  }
  // A stop still going on when the run ends is left out: where he would
  // have stood at the end of it is not known.
  if (stop) out.pop();
  return out;
}

describe('a carrier who leads a pack horse', () => {
  const all = ([0, 1, 2, 3] as const).flatMap(stops);

  it('stops to load and to unload, in the game this is drawn from', () => {
    // Enough of both for what follows to mean something.
    expect(all.filter(stop => stop.loaded > 0).length).toBeGreaterThan(15);
    expect(all.filter(stop => stop.loaded < 0).length).toBeGreaterThan(15);
  });

  it('steps to the horse’s side and stands there, however long they stop', () => {
    for (const stop of all) {
      // From one side of the horse to the other is 0.55 tiles
      // (LEADS_ASIDE), and he comes to a stop over another tenth (CORNER).
      // He used to be drawn walking round and round it, a turn a second.
      expect(stop.walked).toBeLessThan(0.7);
      expect(Math.abs(stop.round)).toBeLessThan(0.6);
      expect(stop.restless).toBe(0);
    }
  });

  it('is at its shoulder then, with the horse on his left', () => {
    for (const stop of all) {
      // Not one he has only turned round in, between two walks.
      if (stop.seconds < 1) continue;
      // LEADS_ASIDE (0.275) to the right of where the sim has him, and the
      // horse within the rope's length (LEAD_ROPE, 0.125) of that.
      expect(stop.right).toBeGreaterThan(0.275 - 0.13);
      expect(stop.right).toBeLessThan(0.275 + 0.13);
      expect(Math.abs(stop.ahead)).toBeLessThan(0.13);
    }
  });
});
