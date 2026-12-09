/**
 * Real hauling, for judging how goods change hands: the sim runs here in the
 * page on a flat map with a headquarters, a building with goods at its door,
 * a building site and some carriers, and the game's own view draws it. Dev
 * server only: /src/render/dev/haul.html. Options in the address:
 *
 *   good=log               what lies at the source's door (a good's key),
 *                          or several and how many: good=charcoal:2,ash:1
 *   n=6                    how many, of one
 *   from=woodcutter        the building it lies at
 *   facing=0               the way its door looks, and the site's: 0 south,
 *                          1 west, 2 north, 3 east
 *   site=charcoalKiln      a site that wants materials (none: site=)
 *   stock=rice:5,log:2     what the headquarters starts with (default: tools)
 *   settlers=3             carriers
 *   horses=0               pack horses
 *   gather=woodcutter      a staffed gatherer with its trees, rock, sand or
 *                          fish in reach (woodcutter, quarry, ironSandPit,
 *                          fishery), in place of the source
 *   nodes=-3:2,-2:4        where those are, in tiles from the gatherer's
 *                          corner
 *   on=from|site|store|gather  what the camera looks at (its door)
 *   distance=9             the camera's distance
 *   season=1.5             the time of year it starts at, in seasons from
 *                          the first spring: 1.5 is high summer, 3.5 deep
 *                          winter, with snow lying
 *   speed=1                ticks a publish, as the game's speed
 *   manual=1               time stands still until window.haul.step() moves
 *                          it, for filming frame by frame
 *   bare=1                 no panel
 */
import type {BuildingSnap, StructuralUpdate} from '../../protocol/messages.ts';
import {SAB_BYTES, SabReader, SabWriter} from '../../protocol/sabLayout.ts';
import {snapBuildings, unitRows} from '../../protocol/snapshot.ts';
import {village} from '../../sim/debug/scenario.ts';
import {BUILDING_DEFS} from '../../sim/defs/buildings.ts';
import {GOOD_DEFS, type GoodAmounts} from '../../sim/defs/goods.ts';
import {SEASON_TICKS} from '../../sim/defs/seasons.ts';
import {doorTile, footprintOf, type Facing} from '../../sim/footprint.ts';
import * as Match from '../../sim/ids/matchStateEnum.ts';
import * as Node from '../../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../../sim/ids/terrainIdEnum.ts';
import type {BuildingTypeId, GoodId} from '../../sim/ids/types.ts';
import * as U from '../../sim/ids/unitTypeIdEnum.ts';
import {tickWorld, TICK_MS} from '../../sim/tick.ts';
import {placeBuilding, spawnUnit, type Building} from '../../sim/world.ts';
import {loadWholeArt} from '../art/gameArt.ts';
import {createMatchView} from '../matchView.ts';

const params = new URLSearchParams(location.search);
if (params.has('bare')) document.body.classList.add('bare');

const goodId = (key: string): GoodId | undefined =>
  GOOD_DEFS.find(d => d.key === key)?.id;
const typeId = (key: string): BuildingTypeId | undefined =>
  BUILDING_DEFS.find(d => d.key === key)?.id;

function amounts(text: string): GoodAmounts {
  const out: GoodAmounts = {};
  for (const part of text.split(',')) {
    const [key, n] = part.split(':');
    const id = goodId(key ?? '');
    if (id !== undefined) out[id] = Number(n ?? 1);
  }
  return out;
}

const {world, hq, at} = village(Number(params.get('settlers') ?? 3));
// High summer, with no snow left, unless another time of year is asked for.
world.tick = Math.round(SEASON_TICKS * Number(params.get('season') ?? 1.5));
if (params.has('stock')) hq.stock = amounts(params.get('stock')!);
for (let i = 0; i < Number(params.get('horses') ?? 0); i++) {
  spawnUnit(world, U.packHorse, 0, at.x + 4.5 + i, at.y + 5.5);
}

const {size} = world.map;
const tile = (x: number, y: number): number => y * size + x;
const places: Record<string, Building> = {store: hq};
const gather = typeId(params.get('gather') ?? '');
if (gather !== undefined) {
  const b = placeBuilding(world, gather, 0, at.x - 5, at.y + 1, {built: true});
  places.gather = b;
  const key = params.get('gather');
  const node =
    key === 'woodcutter'
      ? Node.tree
      : key === 'quarry'
        ? Node.rock
        : key === 'fishery'
          ? Node.fish
          : Node.ironSand;
  const spots = (params.get('nodes') ?? '-3:2,-2:4,-4:4,-3:0')
    .split(',')
    .map(spot => spot.split(':').map(Number) as [number, number]);
  for (const [dx, dy] of spots) {
    const i = tile(b.x + dx, b.y + dy);
    if (node === Node.fish) world.map.terrain[i] = Terrain.water;
    world.map.node[i] = node;
    world.map.nodeAmt[i] = 6;
  }
} else {
  const from = typeId(params.get('from') ?? 'woodcutter')!;
  const b = placeBuilding(world, from, 0, at.x - 5, at.y + 1, {
    built: true,
    facing: Number(params.get('facing') ?? 0) as Facing,
  });
  // One good and how many, or several: good=charcoal:2,ash:1.
  const goods = params.get('good') ?? 'log';
  b.outputs = goods.includes(':')
    ? amounts(goods)
    : {[goodId(goods)!]: Number(params.get('n') ?? 6)};
  // Nobody is sent to work it: what lies at its door is all there is.
  b.paused = true;
  places.from = b;
}
const site = typeId(params.get('site') ?? 'charcoalKiln');
if (site !== undefined) {
  places.site = placeBuilding(world, site, 0, at.x + 5, at.y + 2, {
    facing: Number(params.get('facing') ?? 0) as Facing,
  });
}
world.pendingDeltas.length = 0;

const buildings = new Map<number, BuildingSnap>();
const snap = (): void => {
  buildings.clear();
  for (const b of snapBuildings(world)) buildings.set(b.id, b);
};
snap();

const buffer = new ArrayBuffer(SAB_BYTES);
const writer = new SabWriter(buffer);
const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const view = createMatchView({
  canvas,
  world: {map: world.map, buildings},
  art: await loadWholeArt(),
  units: new SabReader(buffer),
  viewer: 0,
});

/** The slow frame, as the game's worker sends it. */
function struct(): void {
  const tiles = world.pendingDeltas.map(d => d.idx);
  world.pendingDeltas.length = 0;
  snap();
  // Nothing hidden: an update that says the match is over lifts the fog.
  view.update({tiles, allTiles: false, buildings: true}, {
    tick: world.tick,
    mapDeltas: [],
    admin: {enabled: false, instantBuild: false},
    events: [],
    outcome: {state: Match.over},
    invariantViolations: [],
  } as unknown as StructuralUpdate);
}
struct();
view.resize();
const on = places[params.get('on') ?? ''] ?? places.from ?? places.gather!;
const door = doorTile(footprintOf(on), on.facing);
view.focusOn(door.x + 0.5, door.y + 0.5);
view.setDistance(Number(params.get('distance') ?? 9));
window.addEventListener('resize', () => view.resize());

const speed = Number(params.get('speed') ?? 1);
view.setPace(speed);
/** The page's own clock, in milliseconds: wall time, or stepped by hand. */
let now = 0;
let simAt = 0;
writer.publish(unitRows(world), world.tick);

/** Moves the sim on to `now`: `speed` ticks a publish, and the slow frame
 * every fifth tick, as the game's worker does. */
function catchUp(): void {
  while (simAt + TICK_MS <= now) {
    simAt += TICK_MS;
    for (let i = 0; i < speed; i++) {
      tickWorld(world, []);
      if (world.tick % 5 === 0) struct();
    }
    writer.publish(unitRows(world), world.tick);
  }
}

let wanted: ((url: string) => void) | null = null;
function draw(): boolean {
  catchUp();
  const drew = view.frame(now);
  if (drew) {
    wanted?.(canvas.toDataURL('image/jpeg', 0.92));
    wanted = null;
  }
  return drew;
}

const manual = params.has('manual');
const stats = document.getElementById('stats')!;
let wallLast = performance.now();
const loop = (): void => {
  const wall = performance.now();
  if (!manual) {
    now += Math.min(100, wall - wallLast);
    draw();
  }
  wallLast = wall;
  stats.textContent = `tick ${world.tick}`;
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);

Object.assign(window, {
  haul: {
    view,
    world,
    places,
    ready: () => view.stats().ready,
    /** Moves the clock on `ms` and draws, returning a picture of the frame
     * when `picture` is set. */
    step: async (ms: number, picture = false): Promise<string | null> => {
      now += ms;
      if (!picture) {
        draw();
        return null;
      }
      const shot = new Promise<string>(done => (wanted = done));
      if (draw()) return shot;
      wanted = null;
      return null;
    },
    /** Looks at a place on the map, or at somebody. */
    focus: (x: number, y: number, distance?: number) => {
      view.focusOn(x, y);
      if (distance !== undefined) view.setDistance(distance);
    },
    /** The unit rows as they would be published now. */
    rows: () => unitRows(world),
    units: () =>
      [...world.units.values()].map(u => ({
        id: u.id,
        x: u.x,
        y: u.y,
        action: u.action,
        good: u.carryGood,
        count: u.carryCount,
        kind: u.kind,
      })),
  },
});
