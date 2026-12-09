/** Whoever leads a pack horse is drawn beside it: never in it, and standing
 * while the sim has him stand. */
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
import {NO_ID} from '../sim/ids/types.ts';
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

/** What was drawn of one game. */
interface Seen {
  stops: Stop[];
  /** Times the horse was given a leader, who walked to it. */
  fetched: number;
  /** Seconds its leader was drawn in the horse, from when he was sent for
   * it: in its barrel or its quarters, to half his own width. */
  inHorse: number;
  /** The fastest he was drawn going in that time, in tiles a second. */
  fastest: number;
}

/** The horse's body from its middle, in tiles (of 4 m): its barrel is 0.6 m
 * wide, its chest 0.7 m ahead of the saddle and its hocks 0.78 m behind
 * (tools/art/lib/horseRig.ts), and a man is 0.4 m wide. */
const FLANK = (0.3 + 0.2) / 4;
const CHEST = (0.7 + 0.2) / 4;
const HOCKS = (0.78 + 0.2) / 4;

/**
 * The game itself, four minutes of it: `logs` at a woodcutter's door, a kiln
 * to build that wants them, three carriers and a pack horse, drawn at 60
 * frames a second as the match view draws it. `facing` is the way both
 * doors look, which is the way the two come up to them. `late` is to look
 * in on it only once the horse is first led at a walk, as one who joins a
 * game under way does: both are first seen then, he with it on the rope.
 */
function watch(facing: Facing, logs: number, late = false): Seen {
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
  from.outputs = {[Good.log]: logs};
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
  const out: Seen = {stops: [], fetched: 0, inHorse: 0, fastest: 0};
  let stop: Stop | null = null;
  let last: {x: number; z: number; bearing: number} | null = null;
  let now = 0;
  let fetching: number | undefined;
  let drawn: {x: number; z: number} | null = null;
  let looking = !late;
  for (let tick = 0; tick < 20 * 240; tick++) {
    tickWorld(world, []);
    if (!looking) {
      const led = getSlice(world, trainsSlice).get(horse.id);
      const leader = led?.joined ? world.units.get(led.leader) : undefined;
      if (!leader || !isWalking(leader)) continue;
      looking = true;
    }
    writer.publish(unitRows(world), world.tick);
    // The slow frame, every fifth tick, as the game's worker sends it.
    if (world.tick % 5 === 0) people.carrying(snapCargo(world));
    const train = getSlice(world, trainsSlice).get(horse.id);
    // Whoever is sent for the horse, and from when he has reached it.
    const sent = world.units.get(train?.leader ?? NO_ID);
    if (sent?.id !== fetching) out.fetched += sent ? 1 : 0;
    fetching = sent?.id;
    const leader = train?.joined ? sent : undefined;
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
      out.stops.push(stop);
    }
    for (let f = 0; f < 3; f++) {
      now += 50 / 3;
      reader.poll(now);
      people.frame(reader, now, frustum, goods, 1, now);
      if (!sent) {
        drawn = null;
        continue;
      }
      const him = seen.get(sent.id)!;
      const it = seen.get(horse.id)!;
      // The horse looks along (sin, cos) of its heading.
      const dx = him.x - it.x;
      const dz = him.z - it.z;
      const right = dz * Math.sin(it.heading) - dx * Math.cos(it.heading);
      const ahead = dx * Math.sin(it.heading) + dz * Math.cos(it.heading);
      if (Math.abs(right) < FLANK && ahead < CHEST && ahead > -HOCKS) {
        out.inHorse += 1 / 60;
      }
      if (drawn) {
        const went = Math.hypot(him.x - drawn.x, him.z - drawn.z);
        out.fastest = Math.max(out.fastest, went * 60);
      }
      drawn = {x: him.x, z: him.z};
      if (!stop) continue;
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
      stop.right = right;
      stop.ahead = ahead;
    }
  }
  // A stop still going on when the run ends is left out: where he would
  // have stood at the end of it is not known.
  if (stop) out.stops.pop();
  return out;
}

/** Logs at the door, so many trips' worth: each count has the two set off,
 * turn about and stop in other places, and with six alone they were never
 * seen walking into the horse as they did with nine or ten. */
const LOGS = [6, 7, 8, 9, 10, 11, 12, 13, 14];

describe.each(LOGS)(
  'a carrier who leads a pack horse, %i logs to fetch',
  logs => {
    const games = ([0, 1, 2, 3] as const).map(facing => watch(facing, logs));
    const all = games.flatMap(game => game.stops);

    it('stops to load and to unload, in the game this is drawn from', () => {
      // Enough of both for what follows to mean something.
      expect(all.filter(stop => stop.loaded > 0).length).toBeGreaterThan(15);
      expect(all.filter(stop => stop.loaded < 0).length).toBeGreaterThan(15);
    });

    it('steps to the horse’s side and stands there, however long they stop', () => {
      for (const stop of all) {
        // From one side of the horse to the other round its head is half a
        // turn of 0.275 tiles (LEADS_ASIDE), 0.86, and he comes to a stop
        // over another tenth (CORNER). He used to be drawn walking round and
        // round it, a turn a second.
        expect(stop.walked).toBeLessThan(1);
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

    it('is never drawn in the horse: not as he comes for it, nor as they turn', () => {
      // He is sent for it several times a game, more than twice on the
      // whole (with many logs one leader may keep it from trip to trip), and
      // each time used to walk to its middle and out again; and setting off
      // back the way they came he cut across its chest.
      const fetched = games.reduce((n, game) => n + game.fetched, 0);
      expect(fetched).toBeGreaterThan(2 * games.length);
      for (const game of games) expect(game.inHorse).toBe(0);
    });

    it('is not drawn in it when the two are first seen on their way', () => {
      const game = watch(0, logs, true);
      expect(game.stops.length).toBeGreaterThan(5);
      expect(game.inHorse).toBe(0);
    });

    it('is not drawn making a dash for it, to keep out of the horse’s way', () => {
      // His own pace with a horse (1.35 tiles a second, less a tenth) and, on
      // top of it, a step aside at the pace of one made standing
      // (SHORE_PACE, 1.1): what he could be drawn at before.
      for (const game of games) expect(game.fastest).toBeLessThan(1.215 + 1.1);
    });
  },
);
