/**
 * A real fight, for judging how soldiers move and strike: the sim runs here
 * in the page on a bare map, two lines of soldiers are spawned facing each
 * other and ordered to attack, and the game's own view draws them. Dev
 * server only: /src/render/dev/battle.html. Options in the address:
 *
 *   a=ashigaru:6,musketeer:4   the left seat's soldiers (kind:count, ...)
 *   b=ashigaru:6,samurai:2     the right seat's; both default to a mix
 *   gap=10                     tiles between the lines
 *   distance=14                the camera's distance (the game's nearest is
 *                              about 10)
 *   volley=1                   each musketeer fires once an enemy is in range,
 *                              then goes on with the attack
 *   charge=1                   the samurai charge
 *   still=1                    the right seat stands where it is put
 *   trail=1                    the ground between the lines is a worn trail
 *   manual=1                   time stands still until window.battle.step()
 *                              moves it, for filming frame by frame
 *   bare=1                     no panel
 *   tower=1                    a raid on a watchtower's bows: the left seat is
 *                              a watchtower and woodcutters at their huts, and
 *                              holds its ground; the right seat raids them
 */
import type {StructuralUpdate} from '../../protocol/messages.ts';
import {SAB_BYTES, SabReader, SabWriter} from '../../protocol/sabLayout.ts';
import {snapBuildings, unitRows} from '../../protocol/snapshot.ts';
import {VOLLEY_RANGE} from '../../sim/defs/combat.ts';
import {SEASON_TICKS} from '../../sim/defs/seasons.ts';
import * as Ability from '../../sim/ids/abilityIdEnum.ts';
import * as B from '../../sim/ids/buildingTypeIdEnum.ts';
import * as K from '../../sim/ids/commandKindEnum.ts';
import * as Match from '../../sim/ids/matchStateEnum.ts';
import * as PathLevel from '../../sim/ids/pathLevelEnum.ts';
import type {UnitTypeId} from '../../sim/ids/types.ts';
import * as Order from '../../sim/ids/unitOrderEnum.ts';
import * as U from '../../sim/ids/unitTypeIdEnum.ts';
import {playMin} from '../../sim/map.ts';
import {takeUpPost} from '../../sim/systems/staffing.ts';
import {bareWorld} from '../../sim/testUtils.ts';
import {tickWorld, TICK_MS, type PlayerCommand} from '../../sim/tick.ts';
import {placeBuilding, spawnUnit, type Unit} from '../../sim/world.ts';
import {loadWholeArt} from '../art/gameArt.ts';
import {createMatchView} from '../matchView.ts';

const params = new URLSearchParams(location.search);
if (params.has('bare')) document.body.classList.add('bare');

const KINDS: Record<string, UnitTypeId> = {
  ashigaru: U.ashigaru,
  musketeer: U.musketeer,
  samurai: U.samurai,
  settler: U.settler,
};

function army(text: string): UnitTypeId[] {
  return text.split(',').flatMap(part => {
    const [key, n] = part.split(':');
    const kind = KINDS[key ?? ''];
    return kind === undefined
      ? []
      : Array<UnitTypeId>(Number(n ?? 1)).fill(kind);
  });
}

const world = bareWorld(2, 64, 3);
const O = playMin(world.map);
const mid = O + 32;
const gap = Number(params.get('gap') ?? 10);
if (params.has('trail')) {
  for (let x = mid - gap; x <= mid + gap; x++) {
    for (let y = mid - 4; y <= mid + 4; y++) {
      world.map.pathLevel[y * world.map.size + x] = PathLevel.trail;
    }
  }
}

/** A seat's soldiers in ranks: the kinds that lead in front. */
function line(kinds: UnitTypeId[], owner: number, side: number): Unit[] {
  const rank = (k: UnitTypeId): number =>
    k === U.ashigaru ? 0 : k === U.samurai ? 1 : 2;
  const sorted = [...kinds].sort((p, q) => rank(p) - rank(q));
  const across = 6;
  return sorted.map((kind, i) => {
    const r = Math.floor(i / across);
    const c = (i % across) - (Math.min(across, sorted.length) - 1) / 2;
    const u = spawnUnit(
      world,
      kind,
      owner,
      mid + side * (gap / 2 + r) + 0.5,
      mid + c + 0.5,
    );
    if (kind === U.musketeer) u.ammo = 3;
    return u;
  });
}
const left = line(
  army(params.get('a') ?? 'ashigaru:6,musketeer:4,samurai:1'),
  0,
  -1,
);
const right = line(
  army(params.get('b') ?? 'ashigaru:6,musketeer:3,samurai:2'),
  1,
  1,
);

/** The left seat's watchtower, and its woodcutters at work beside it. */
const tower = params.has('tower');
if (tower) {
  placeBuilding(world, B.watchtower, 0, mid - gap / 2 - 1, mid - 1, {
    built: true,
  });
  for (const [dx, dy] of [
    [-9, -4],
    [-9, 2],
    [-13, -1],
  ] as const) {
    const hut = placeBuilding(world, B.woodcutter, 0, mid + dx, mid + dy, {
      built: true,
    });
    const u = spawnUnit(world, U.settler, 0, mid + dx + 0.5, mid + dy + 2.5);
    takeUpPost(world, u, hut);
  }
}

const orders: PlayerCommand[] = [];
const ids = (units: Unit[], kind?: UnitTypeId): number[] =>
  units.filter(u => kind === undefined || u.kind === kind).map(u => u.id);
for (const [playerId, units, toward] of [
  [0, left, 1],
  [1, right, -1],
] as const) {
  if (playerId === 1 && params.has('still')) continue;
  if (playerId === 0 && tower) continue;
  orders.push({
    playerId,
    cmd: {
      kind: K.attackMove,
      unitIds: ids(units),
      x: mid + toward * gap,
      y: mid,
      queue: false,
      half: false,
    },
  });
  if (params.has('charge') && ids(units, U.samurai).length) {
    orders.push({
      playerId,
      cmd: {
        kind: K.useAbility,
        ability: Ability.charge,
        unitIds: ids(units, U.samurai),
        x: mid + toward * gap,
        y: mid,
      },
    });
  }
}

const buffer = new ArrayBuffer(SAB_BYTES);
const writer = new SabWriter(buffer);
const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const view = createMatchView({
  canvas,
  world: {
    map: world.map,
    buildings: new Map(snapBuildings(world).map(b => [b.id, b])),
  },
  art: await loadWholeArt(),
  units: new SabReader(buffer),
  viewer: 0,
});
// Nothing hidden: an update that says the match is over lifts the fog.
// High summer, with no snow left.
view.update({tiles: [], allTiles: false, buildings: true}, {
  tick: SEASON_TICKS * 1.5,
  mapDeltas: [],
  admin: {enabled: false, instantBuild: false},
  events: [],
  outcome: {state: Match.over},
  invariantViolations: [],
} as unknown as StructuralUpdate);
view.resize();
// A raid on the tower is watched with its deck, high up, in the middle.
if (tower) view.focusOn(mid - gap / 2 + 1, mid - 1);
else view.focusOn(mid + 0.5, mid + 0.5);
view.setDistance(Number(params.get('distance') ?? 14));
window.addEventListener('resize', () => view.resize());

/** The page's own clock, in milliseconds: wall time, or stepped by hand. */
let now = 0;
let simAt = 0;
let started = false;
writer.publish(unitRows(world), world.tick);

/** Moves the sim on to `now`, a tick at a time, publishing each. */
/** Each loaded musketeer's shot at the nearest enemy in range, and the
 * attack taken up again once it has fired. */
function shots(): PlayerCommand[] {
  if (!params.has('volley')) return [];
  const out: PlayerCommand[] = [];
  const units = [...world.units.values()].filter(u => u.hp > 0);
  for (const u of units) {
    if (u.kind !== U.musketeer) continue;
    if (u.ammo > 0 && u.abilityCooldown === 0) {
      const foe = units
        .filter(o => o.owner !== u.owner)
        .map(o => ({o, d: Math.hypot(o.x - u.x, o.y - u.y)}))
        .sort((p, q) => p.d - q.d)[0];
      if (!foe || foe.d > VOLLEY_RANGE - 0.5) continue;
      out.push({
        playerId: u.owner,
        cmd: {
          kind: K.useAbility,
          ability: Ability.volley,
          unitIds: [u.id],
          x: Math.floor(foe.o.x),
          y: Math.floor(foe.o.y),
        },
      });
    } else if (u.order === Order.none && u.ammo < 3) {
      out.push({
        playerId: u.owner,
        cmd: {
          kind: K.attackMove,
          unitIds: [u.id],
          x: mid + (u.owner === 0 ? 1 : -1) * gap,
          y: mid,
          queue: false,
          half: false,
        },
      });
    }
  }
  return out;
}

function catchUp(): void {
  while (simAt + TICK_MS <= now) {
    simAt += TICK_MS;
    tickWorld(world, started ? shots() : orders);
    started = true;
    writer.publish(unitRows(world), world.tick);
  }
}

let wanted: ((url: string) => void) | null = null;
function draw(): boolean {
  catchUp();
  const drew = view.frame(now);
  if (drew) {
    wanted?.(canvas.toDataURL('image/jpeg', 0.9));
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
  const alive = [...world.units.values()].filter(u => u.hp > 0);
  stats.textContent = `tick ${world.tick}, ${alive.filter(u => u.owner === 0).length} left v ${alive.filter(u => u.owner === 1).length} right`;
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);

Object.assign(window, {
  battle: {
    view,
    world,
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
    focus: (x: number, y: number, distance?: number) => {
      view.focusOn(mid + x, mid + y);
      if (distance !== undefined) view.setDistance(distance);
    },
  },
});
