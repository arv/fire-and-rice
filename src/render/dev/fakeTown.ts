/**
 * A made-up world for looking at the view before the sim can make one: a town
 * on the generated map with a building in every kind of trouble, roads,
 * carriers walking them with goods, workers, soldiers and pack horses.
 * Nothing here is the game's rules.
 */
import type {BuildingSnap} from '../../protocol/messages.ts';
import type {UnitRow} from '../../protocol/sabLayout.ts';
import {previewBuilding} from '../../protocol/snapshot.ts';
import {tileIdx} from '../../shared/grid.ts';
import {Rng} from '../../shared/rng.ts';
import {buildingDef} from '../../sim/defs/buildings.ts';
import {GOOD_IDS, NO_GOOD} from '../../sim/defs/goods.ts';
import {
  doorTile,
  footprintOf,
  forEachFootprintTile,
  placementProblem,
} from '../../sim/footprint.ts';
import * as State from '../../sim/ids/buildingStateEnum.ts';
import * as Status from '../../sim/ids/buildingStatusEnum.ts';
import * as B from '../../sim/ids/buildingTypeIdEnum.ts';
import * as Crop from '../../sim/ids/cropStageEnum.ts';
import * as Good from '../../sim/ids/goodIdEnum.ts';
import * as PathLevel from '../../sim/ids/pathLevelEnum.ts';
import type {BuildingTypeId, GoodId, UnitTypeId} from '../../sim/ids/types.ts';
import * as Action from '../../sim/ids/unitActionEnum.ts';
import * as U from '../../sim/ids/unitTypeIdEnum.ts';
import * as Upgrade from '../../sim/ids/upgradeIdEnum.ts';
import {recomputeTileBlocked, type GameMap} from '../../sim/map.ts';
import {generateMap} from '../../sim/mapGen.ts';
import {findPath} from '../../sim/path.ts';

interface Plan {
  type: BuildingTypeId;
  /** Where to try first, in tiles from the headquarters. */
  dx: number;
  dy: number;
  owner?: number;
  with?: Partial<BuildingSnap>;
}

const working = {status: Status.ok, progress01: 0.5, staffed: true};

const PLANS: Plan[] = [
  {
    type: B.headquarters,
    dx: 0,
    dy: 0,
    with: {
      stock: {
        [Good.log]: 40,
        [Good.stone]: 22,
        [Good.rice]: 60,
        [Good.axe]: 3,
        [Good.hammer]: 3,
        [Good.spear]: 5,
        [Good.sake]: 2,
      },
    },
  },
  // Goods piling up: nobody takes them away.
  {
    type: B.woodcutter,
    dx: -10,
    dy: -6,
    with: {status: Status.outputFull, outputs: {[Good.log]: 12}},
  },
  {
    type: B.woodcutter,
    dx: -13,
    dy: -9,
    with: {...working, outputs: {[Good.log]: 3}},
  },
  {
    type: B.charcoalKiln,
    dx: -7,
    dy: 5,
    with: {...working, inputs: {[Good.log]: 4}, outputs: {[Good.charcoal]: 2}},
  },
  {
    type: B.charcoalKiln,
    dx: -4,
    dy: 8,
    with: {status: Status.noInput, missing: Good.log},
  },
  {
    type: B.charcoalKiln,
    dx: -11,
    dy: 8,
    with: {
      status: Status.outputFull,
      inputs: {[Good.log]: 6},
      outputs: {[Good.charcoal]: 8, [Good.ash]: 5},
    },
  },
  {
    type: B.quarry,
    dx: 9,
    dy: 10,
    with: {
      status: Status.noFood,
      missing: Good.rice,
      outputs: {[Good.stone]: 4},
    },
  },
  {
    type: B.tatara,
    dx: 8,
    dy: -4,
    with: {
      status: Status.noInput,
      missing: Good.charcoal,
      inputs: {[Good.ironSand]: 6},
    },
  },
  {
    type: B.smithy,
    dx: 5,
    dy: -8,
    with: {status: Status.noTool, missing: Good.hammer},
  },
  {
    type: B.smithy,
    dx: 11,
    dy: 1,
    with: {
      ...working,
      inputs: {[Good.pigIron]: 2, [Good.charcoal]: 2},
      outputs: {[Good.spear]: 3, [Good.axe]: 1},
    },
  },
  {
    type: B.sakeBrewery,
    dx: -2,
    dy: -9,
    with: {...working, inputs: {[Good.rice]: 6}, outputs: {[Good.sake]: 4}},
  },
  {
    type: B.fishery,
    dx: 14,
    dy: -14,
    with: {...working, outputs: {[Good.fish]: 5}},
  },
  {
    type: B.forester,
    dx: -14,
    dy: -3,
    with: {status: Status.noWorker},
  },
  {
    type: B.ironSandPit,
    dx: 12,
    dy: -9,
    with: {status: Status.noResource},
  },
  {type: B.ricePaddy, dx: 3, dy: 11, with: working},
  {
    type: B.ricePaddy,
    dx: 6,
    dy: 11,
    with: {
      status: Status.outputFull,
      outputs: {[Good.rice]: 12, [Good.straw]: 12},
    },
  },
  {
    type: B.granary,
    dx: 4,
    dy: 5,
    with: {stock: {[Good.rice]: 30, [Good.fish]: 8}},
  },
  {type: B.stable, dx: -7, dy: -3, with: {status: Status.paused, paused: true}},
  {
    type: B.fort,
    dx: -6,
    dy: 13,
    with: {
      state: State.site,
      needs: {[Good.stone]: 3, [Good.log]: 1},
      status: Status.noMaterials,
      missing: Good.stone,
    },
  },
  {
    type: B.market,
    dx: -13,
    dy: 3,
    with: {state: State.site, needs: {}, build01: 0.55},
  },
  {
    type: B.shrine,
    dx: 4,
    dy: -3,
    with: working,
  },
  {
    type: B.temple,
    dx: -6,
    dy: -13,
    with: {
      state: State.site,
      needs: {[Good.coin]: 10, [Good.log]: 4, [Good.stone]: 4},
      status: Status.unreachable,
      missing: Good.log,
    },
  },
  {type: B.watchtower, dx: 16, dy: 5, with: working},
  {type: B.castle, dx: 10, dy: -17, with: working},
  {type: B.teaHouse, dx: -4, dy: -5, with: working},
  {type: B.scribeHouse, dx: 0, dy: 8, with: working},
  // The rest of the designs, and more of the common ones: a busy town.
  {type: B.harbour, dx: -20, dy: -14, with: working},
  {type: B.castleTown, dx: 19, dy: -3, with: working},
  {type: B.teaPlantation, dx: -19, dy: 12, with: working},
  {type: B.swordsmith, dx: 14, dy: 8, with: working},
  {type: B.powderMill, dx: 18, dy: 12, with: working},
  {type: B.market, dx: 9, dy: -13, with: working},
  {type: B.temple, dx: -16, dy: 18, with: working},
  {type: B.shrine, dx: -9, dy: 16, with: working},
  {type: B.granary, dx: -17, dy: 3, with: working},
  {type: B.stable, dx: 13, dy: 15, with: working},
  {type: B.forester, dx: -18, dy: -8, with: working},
  {type: B.ironSandPit, dx: 20, dy: -12, with: working},
  {type: B.quarry, dx: 20, dy: 18, with: working},
  {type: B.woodcutter, dx: -22, dy: -2, with: working},
  {type: B.woodcutter, dx: -21, dy: 7, with: working},
  {type: B.woodcutter, dx: -9, dy: -17, with: working},
  {type: B.charcoalKiln, dx: -14, dy: 13, with: working},
  {type: B.charcoalKiln, dx: 1, dy: -14, with: working},
  {type: B.fishery, dx: 2, dy: 16, with: working},
  {type: B.ricePaddy, dx: -3, dy: 16, with: working},
  {
    type: B.ricePaddy,
    dx: 0,
    dy: 13,
    with: {...working, crop: Crop.growing, cropLoads: 12},
  },
  {
    type: B.ricePaddy,
    dx: 9,
    dy: 15,
    with: {...working, crop: Crop.ripe, cropLoads: 7},
  },
  // Improved: a weir, fertilised and surveyed.
  {
    type: B.ricePaddy,
    dx: 3,
    dy: 15,
    with: {
      ...working,
      crop: Crop.growing,
      cropLoads: 18,
      upgrades: [Upgrade.irrigationWeir, Upgrade.fertilising],
      surveyed: true,
    },
  },
  {type: B.sakeBrewery, dx: 16, dy: -7, with: working},
  {type: B.teaHouse, dx: -17, dy: -3, with: working},
  {type: B.smithy, dx: -3, dy: -19, with: working},
  {type: B.tatara, dx: 3, dy: -20, with: working},
  {type: B.scribeHouse, dx: 16, dy: 1, with: working},
  {
    type: B.fort,
    dx: -12,
    dy: -7,
    with: {...working, upgrade: Upgrade.castle, needs: {[Good.stone]: 5}},
  },
  {type: B.fort, dx: 8, dy: 3, with: working},
  {
    type: B.temple,
    dx: 13,
    dy: -2,
    with: {state: State.site, needs: {}, build01: 0.35},
  },
  {
    type: B.castle,
    dx: -13,
    dy: -18,
    with: {state: State.site, needs: {}, build01: 0.75},
  },
  // A rival's camp, out in the fog.
  {type: B.headquarters, dx: 30, dy: 26, owner: 1},
  {type: B.watchtower, dx: 24, dy: 20, owner: 1},
  {type: B.fort, dx: 20, dy: 26, owner: 1},
];

interface Route {
  /** Tile centres from one door to the other. */
  xs: number[];
  ys: number[];
  /** The distance along the route at each point. */
  at: number[];
  length: number;
  good: GoodId;
}

export interface FakeUnit {
  id: number;
  kind: UnitTypeId;
  owner: number;
  role: 'carrier' | 'worker' | 'idler' | 'soldier';
  route: Route | null;
  /** Along the route and back, in tiles. */
  s: number;
  speed: number;
  x: number;
  y: number;
  /** Sideways off the route, so that two-way traffic passes. */
  lane: number;
  good: GoodId | typeof NO_GOOD;
  count: number;
  /** A worker's trade, its building's. */
  profession?: number;
}

export interface Town {
  map: GameMap;
  buildings: Map<number, BuildingSnap>;
  units: FakeUnit[];
  /** The middle of the town, in tiles. */
  centre: {x: number; y: number};
}

function place(
  map: GameMap,
  buildings: Map<number, BuildingSnap>,
  id: number,
  plan: Plan,
  centre: {x: number; y: number},
): BuildingSnap | null {
  const view = {map, buildings: buildings.values()};
  const side = buildingDef(plan.type).size;
  const owner = plan.owner ?? 0;
  // Outward in rings from the wanted spot to the first free ground. Siting
  // rules (rock, water) are not this scene's concern, only room.
  for (let r = 0; r < 14; r++) {
    for (let oy = -r; oy <= r; oy++) {
      for (let ox = -r; ox <= r; ox++) {
        if (Math.max(Math.abs(ox), Math.abs(oy)) !== r) continue;
        const x = centre.x + plan.dx + ox;
        const y = centre.y + plan.dy + oy;
        const problem = placementProblem(
          {...view, buildings: buildings.values()},
          owner,
          plan.type,
          x,
          y,
        );
        if (
          problem === 'occupied' ||
          problem === 'outOfBounds' ||
          problem === 'doorBlocked' ||
          problem === 'coversDoor' ||
          problem === 'badGround' ||
          problem === 'tooSteep'
        ) {
          continue;
        }
        // A tile of room all round.
        let crowded = false;
        for (let ty = y - 1; ty <= y + side; ty++) {
          for (let tx = x - 1; tx <= x + side; tx++) {
            if (map.buildingAt[tileIdx(tx, ty, map.size)] !== -1)
              crowded = true;
          }
        }
        if (crowded) continue;
        const snap = {
          ...previewBuilding(id, plan.type, owner, x, y),
          ...plan.with,
        };
        buildings.set(id, snap);
        forEachFootprintTile({x, y, side}, (tx, ty) => {
          const i = tileIdx(tx, ty, map.size);
          map.buildingAt[i] = id;
          recomputeTileBlocked(map, i);
        });
        return snap;
      }
    }
  }
  return null;
}

function routeBetween(
  map: GameMap,
  a: BuildingSnap,
  b: BuildingSnap,
  good: GoodId,
): Route | null {
  const from = doorTile(footprintOf(a), a.facing);
  const to = doorTile(footprintOf(b), b.facing);
  const path = findPath(map, from.x, from.y, to.x, to.y);
  if (!path) return null;
  const tiles = [tileIdx(from.x, from.y, map.size), ...path];
  const xs = tiles.map(i => (i % map.size) + 0.5);
  const ys = tiles.map(i => Math.floor(i / map.size) + 0.5);
  const at = [0];
  for (let i = 1; i < tiles.length; i++) {
    at.push(at[i - 1]! + Math.hypot(xs[i]! - xs[i - 1]!, ys[i]! - ys[i - 1]!));
  }
  return {xs, ys, at, length: at[at.length - 1]!, good};
}

export function makeTown(walkers: number, play = 112, seed = 7): Town {
  const rng = new Rng(seed);
  const {map, starts} = generateMap(rng, play, 2);
  const centre = {x: starts[0]!.x, y: starts[0]!.y};
  const buildings = new Map<number, BuildingSnap>();
  const placed: BuildingSnap[] = [];
  PLANS.forEach((plan, n) => {
    const b = place(map, buildings, 10_000 + n, plan, centre);
    if (b) placed.push(b);
  });
  const mine = placed.filter(b => b.owner === 0);
  const hq = mine[0]!;

  // Every building has a road home; the near end of each is paved.
  const routes: Route[] = [];
  const cargo: GoodId[] = [
    Good.log,
    Good.log,
    Good.charcoal,
    Good.rice,
    Good.stone,
    Good.log,
    Good.ironSand,
    Good.pigIron,
    Good.spear,
    Good.sake,
    Good.fish,
    Good.straw,
  ];
  mine.slice(1).forEach((b, n) => {
    const good = cargo[n % cargo.length]!;
    const route = routeBetween(map, b, hq, good);
    if (!route) return;
    routes.push(route);
    route.xs.forEach((x, i) => {
      const t = tileIdx(Math.floor(x), Math.floor(route.ys[i]!), map.size);
      const far = route.length - route.at[i]!;
      map.pathLevel[t] = Math.max(
        map.pathLevel[t]!,
        far < 9 || n % 3 === 0 ? PathLevel.road : PathLevel.trail,
      );
    });
  });
  // Every good goes round at least once, so each can be looked at.
  const everyGood = GOOD_IDS.slice();

  const units: FakeUnit[] = [];
  let id = 1;
  const add = (u: Partial<FakeUnit>): void => {
    units.push({
      id: id++,
      kind: U.settler,
      owner: 0,
      role: 'carrier',
      route: null,
      s: 0,
      speed: 1.5,
      x: 0,
      y: 0,
      lane: 0.2,
      good: NO_GOOD,
      count: 0,
      ...u,
    });
  };
  const idlers = Math.round(walkers * 0.06);
  const soldiers = Math.min(24, Math.round(walkers * 0.05));
  const crew = Math.max(0, walkers - idlers - soldiers - mine.length);
  for (let n = 0; n < crew; n++) {
    const route = routes[n % routes.length]!;
    const horse = n % 23 === 5;
    const special = n < everyGood.length;
    const loaded = rng.next();
    add({
      kind: horse ? U.packHorse : U.settler,
      route,
      s: rng.next() * route.length * 2,
      speed: 1.25 + rng.next() * 0.5,
      lane: 0.14 + rng.next() * 0.16,
      good: special ? everyGood[n]! : route.good,
      count: horse ? 3 : loaded < 0.75 ? 1 : loaded < 0.92 ? 2 : 3,
    });
  }
  for (const b of mine) {
    if (b.state !== State.built || b.status !== Status.ok) continue;
    const door = doorTile(footprintOf(b), b.facing);
    add({
      kind: U.worker,
      role: 'worker',
      profession: buildingDef(b.type).worker,
      x: door.x - 0.15 + rng.next() * 0.2,
      y: door.y + 0.75,
    });
  }
  for (let n = 0; n < idlers; n++) {
    add({
      role: 'idler',
      x: hq.x - 1 + rng.next() * 5,
      y: hq.y + 4.6 + rng.next() * 1.6,
    });
  }
  const kinds = [U.ashigaru, U.ashigaru, U.musketeer, U.samurai];
  for (let n = 0; n < soldiers; n++) {
    add({
      kind: kinds[n % kinds.length]!,
      role: 'soldier',
      x: hq.x + 6 + (n % 8) * 0.9,
      y: hq.y - 2.5 + Math.floor(n / 8) * 0.9,
    });
  }
  // The rival's men, and one of the viewer's to look at them.
  const rival = placed.find(b => b.owner === 1);
  if (rival) {
    for (let n = 0; n < 8; n++) {
      add({
        kind: U.ashigaru,
        owner: 1,
        role: 'soldier',
        x: rival.x - 1 + n * 0.8,
        y: rival.y + 4.5,
      });
    }
  }
  return {map, buildings, units, centre: {x: hq.x + 1.5, y: hq.y + 1.5}};
}

/** Walk the town on by `dt` seconds and describe it as the sim would. */
export function stepTown(town: Town, dt: number): UnitRow[] {
  return town.units.map(u => {
    let action: number = Action.idle;
    let good = u.good;
    let count = u.count;
    let facing = 0;
    let targetDist = 0;
    const route = u.route;
    if (route) {
      u.s = (u.s + u.speed * dt) % (route.length * 2);
      const back = u.s > route.length;
      const s = back ? route.length * 2 - u.s : u.s;
      let i = 1;
      while (i < route.at.length - 1 && route.at[i]! < s) i++;
      const a = route.at[i - 1]!;
      const f = (s - a) / Math.max(1e-6, route.at[i]! - a);
      const x0 = route.xs[i - 1]!;
      const y0 = route.ys[i - 1]!;
      const dx = route.xs[i]! - x0;
      const dy = route.ys[i]! - y0;
      const d = Math.hypot(dx, dy) || 1;
      const way = back ? -1 : 1;
      u.x = x0 + dx * f - (dy / d) * u.lane * way;
      u.y = y0 + dy * f + (dx / d) * u.lane * way;
      action = Action.walk;
      // Out loaded, home empty-handed.
      if (back) {
        good = NO_GOOD;
        count = 0;
      }
    } else if (u.role === 'worker') {
      action = Action.work;
      // Facing north, at the wall.
      facing = 128;
      targetDist = 8;
    }
    return {
      id: u.id,
      x: u.x,
      y: u.y,
      maxHp: 40,
      kind: u.kind,
      owner: u.owner,
      hpPct: 255,
      action,
      order: 0,
      profession: u.profession ?? 0,
      carryGood: good,
      carryCount: count,
      rank: 0,
      ammo: 0,
      facing,
      targetDist,
      flags: 0,
    };
  });
}
