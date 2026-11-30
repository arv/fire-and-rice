/**
 * What the debug overlay shows. Task 1B fills it with travel times,
 * reservations and jams; the shell forwards it and the view draws it, so
 * adding to what is shown needs no change outside this directory. Plain
 * JSON: the server sends it too.
 */
import {buildingDef} from '../defs/buildings.ts';
import {totalGoods} from '../defs/goods.ts';
import {TRAIL_AT} from '../defs/roads.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import * as Profession from '../ids/professionIdEnum.ts';
import type {BuildingStatus, Owner} from '../ids/types.ts';
import {costToTicks, fieldCounts, travelCost, UNREACHABLE} from '../routing.ts';
import {queues} from '../systems/logisticsDoors.ts';
import {
  isCarrier,
  jobsSlice,
  TO_DEST,
  TO_SOURCE,
} from '../systems/logisticsJobs.ts';
import {doorIdx} from '../systems/logisticsPlaces.ts';
import {tileOf} from '../systems/movement.ts';
import {getSlice} from '../systems/system.ts';
import {findBuilding, isDead, type World} from '../world.ts';

export interface DebugOverlay {
  lines: string[];
  /** Tiles to tint, with a strength of 0..1. */
  heat: {tile: number; value: number}[];
  /** Segments to draw, in tile coordinates. */
  arrows: {x0: number; y0: number; x1: number; y1: number}[];
}

/** Most arrows drawn: enough to read the flow by. */
const MOST_ARROWS = 400;
/** A queue this long tints its door at full strength. */
const LONG_QUEUE = 6;

const STUCK: readonly [BuildingStatus, string][] = [
  [Status.noWorker, 'no worker'],
  [Status.noTool, 'no tool'],
  [Status.noMaterials, 'no materials'],
  [Status.noInput, 'no input'],
  [Status.outputFull, 'goods not collected'],
  [Status.noResource, 'nothing to gather'],
  [Status.unreachable, 'unreachable'],
];

/** With a `viewer`, only what that seat may know: a networked match asks
 * with one, so nothing of a rival's may go in then. */
export function debugOverlay(world: World, viewer?: Owner): DebugOverlay {
  const mine = (owner: Owner): boolean =>
    viewer === undefined || owner === viewer;
  const {map} = world;
  const heat = new Map<number, number>();
  const arrows: DebugOverlay['arrows'] = [];

  let units = 0;
  let carriers = 0;
  let builders = 0;
  let workers = 0;
  for (const u of world.units.values()) {
    if (!mine(u.owner)) continue;
    units++;
    if (isDead(u)) continue;
    if (isCarrier(u)) carriers++;
    else if (u.profession === Profession.builder) builders++;
    else if (u.profession !== Profession.none) workers++;
  }

  // Where the hands are going, and how far the walks are.
  let jobs = 0;
  let hauling = 0;
  let walk = 0;
  let walks = 0;
  for (const [unitId, job] of getSlice(world, jobsSlice)) {
    const unit = world.units.get(unitId);
    if (!unit || !mine(unit.owner)) continue;
    jobs++;
    if (unit.carryGood !== 0) hauling++;
    if (job.phase !== TO_SOURCE && job.phase !== TO_DEST) continue;
    const b = findBuilding(world, job.phase === TO_SOURCE ? job.from : job.to);
    if (!b) continue;
    const door = doorIdx(world, b);
    const cost = travelCost(world, tileOf(world, unit), door);
    if (cost < UNREACHABLE) {
      walk += costToTicks(cost);
      walks++;
    }
    if (arrows.length < MOST_ARROWS) {
      arrows.push({
        x0: unit.x,
        y0: unit.y,
        x1: (door % map.size) + 0.5,
        y1: ((door / map.size) | 0) + 0.5,
      });
    }
  }

  // Foot traffic, as the ground remembers it. It is everybody's, so a seat
  // is not shown it.
  if (viewer === undefined) {
    for (let i = 0; i < map.wear.length; i++) {
      if (map.wear[i]! >= 1) {
        heat.set(i, Math.min(0.7, map.wear[i]! / (TRAIL_AT * 4)));
      }
    }
  }

  // Doors with people waiting at them.
  let queued = 0;
  let longest = 0;
  let longestAt = '';
  for (const [id, queue] of queues(world)) {
    const b = findBuilding(world, id);
    if (!b || !mine(b.owner)) continue;
    const waiting = queue.filter(c => c.job.timer < 0).length;
    queued += waiting;
    if (waiting > longest) {
      longest = waiting;
      longestAt = buildingDef(b.type).name;
    }
    if (waiting > 0) {
      heat.set(doorIdx(world, b), Math.min(1, waiting / LONG_QUEUE));
    }
  }

  let waitingAtDoors = 0;
  let sites = 0;
  const stuck = new Map<BuildingStatus, number>();
  for (const b of world.buildings.values()) {
    if (b.dead || !mine(b.owner)) continue;
    waitingAtDoors += totalGoods(b.outputs);
    if (b.state === State.site) sites++;
    if (b.status !== Status.ok) {
      stuck.set(b.status, (stuck.get(b.status) ?? 0) + 1);
    }
  }
  const why = STUCK.filter(([status]) => stuck.has(status)).map(
    ([status, words]) => `${words} ${stuck.get(status)}`,
  );

  const seconds = (ticks: number): string => (ticks / 20).toFixed(1);
  return {
    lines: [
      `tick ${world.tick}, ${units} units`,
      `carriers ${carriers} (${carriers - jobs > 0 ? carriers - jobs : 0} spare), builders ${builders}, workers ${workers}`,
      `jobs ${jobs}: ${hauling} with goods in hand` +
        (walks > 0 ? `, walks left average ${seconds(walk / walks)} s` : ''),
      `waiting at doors: ${queued}` +
        (longest > 0 ? `, longest ${longest} at ${longestAt}` : ''),
      `goods stacked outside ${waitingAtDoors}, sites ${sites}`,
      `stopped: ${why.join(', ') || 'none'}`,
      `travel fields held ${fieldCounts(world).held}`,
    ],
    heat: [...heat].map(([tile, value]) => ({tile, value})),
    arrows,
  };
}
