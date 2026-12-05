/** Where soldiers stand: off the water, and a horse's width from each other. */
import {describe, expect, it} from 'vitest';
import {tileIdx} from '../../shared/grid.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Terrain from '../ids/terrainIdEnum.ts';
import type {UnitTypeId as Kind} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {playMin, recomputeTileBlocked} from '../map.ts';
import {bareWorld} from '../testUtils.ts';
import {tickWorld, type PlayerCommand} from '../tick.ts';
import {spawnUnit, type Unit, type World} from '../world.ts';

const {ashigaru, samurai} = UnitTypeId;

/** Half a body, in tiles: a soldier whose middle is closer than this to the
 * water has part of itself over it. Written here and not imported, so that
 * the test says what the rule is and not what the code happens to hold. */
const HALF_BODY = 0.15;
/** Ticks of standing still after which a soldier counts as settled. */
const SETTLED = 20;
/** A horse's width: how far apart two riders stand, middle to middle. */
const HORSE_WIDTH = 0.9;

/** A small deterministic generator, so that a failing case can be replayed. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

function man(
  world: World,
  x: number,
  y: number,
  kind: Kind,
  owner: number,
): Unit {
  const o = playMin(world.map);
  return spawnUnit(world, kind, owner, o + x, o + y);
}

/** How far from (x, y) the nearest water tile is, in tiles; Infinity when
 * none is within a tile. */
function waterGap(world: World, x: number, y: number): number {
  const {map} = world;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  let best = Infinity;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (map.terrain[tileIdx(tx + dx, ty + dy, map.size)] !== Terrain.water) {
        continue;
      }
      const cx = Math.max(tx + dx, Math.min(x, tx + dx + 1));
      const cy = Math.max(ty + dy, Math.min(y, ty + dy + 1));
      best = Math.min(best, Math.hypot(cx - x, cy - y));
    }
  }
  return best;
}

/** Every tile west of column `shore` is water. */
function lakeWest(world: World, shore: number): void {
  const {map} = world;
  const o = playMin(map);
  for (let y = 0; y < map.play; y++) {
    for (let x = 0; x < shore; x++) {
      const idx = tileIdx(o + x, o + y, map.size);
      map.terrain[idx] = Terrain.water;
      recomputeTileBlocked(map, idx);
    }
  }
}

/** A crowd standing within a tile of the shore: pushed apart by each other,
 * with the water on one side. Returns the closest any soldier came to the
 * water, over the run. */
function shoreCrowd(seed: number, kind: Kind): number {
  const next = rng(seed);
  const world = bareWorld(2);
  const shore = 20;
  lakeWest(world, shore);
  const n = 6 + Math.floor(next() * 10);
  const crowd = Array.from({length: n}, (_, i) =>
    man(
      world,
      shore + 0.3 + next() * 0.9,
      20 + next() * 1.5,
      kind,
      i % 2 === 0 ? 0 : 1,
    ),
  );
  let closest = Infinity;
  for (let t = 0; t < 200; t++) {
    tickWorld(world, []);
    for (const u of crowd) {
      closest = Math.min(closest, waterGap(world, u.x, u.y));
      expect(
        world.map.blocked[
          tileIdx(Math.floor(u.x), Math.floor(u.y), world.map.size)
        ],
      ).toBe(0);
    }
  }
  return closest;
}

describe('a soldier pushed towards the water', () => {
  it('keeps its whole body on the ground, however hard a crowd presses', () => {
    for (let seed = 1; seed <= 40; seed++) {
      expect(shoreCrowd(seed, ashigaru), `seed ${seed}`).toBeGreaterThanOrEqual(
        HALF_BODY - 1e-9,
      );
    }
  });

  it('keeps a rider off the water too', () => {
    for (let seed = 1; seed <= 40; seed++) {
      expect(shoreCrowd(seed, samurai), `seed ${seed}`).toBeGreaterThanOrEqual(
        HALF_BODY - 1e-9,
      );
    }
  });

  it('keeps a walker that is shoved along the shore off the water', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const next = rng(seed);
      const world = bareWorld(2);
      lakeWest(world, 20);
      const own = Array.from({length: 8}, () =>
        man(world, 20.4 + next() * 0.8, 15 + next() * 3, ashigaru, 0),
      );
      const o = playMin(world.map);
      const orders: PlayerCommand[] = [
        {
          playerId: 0,
          cmd: {
            kind: K.moveUnits,
            unitIds: own.map(u => u.id),
            x: o + 20,
            y: o + 40,
            queue: false,
          },
        },
      ];
      let closest = Infinity;
      for (let t = 0; t < 400; t++) {
        tickWorld(world, t === 0 ? orders : []);
        for (const u of own)
          closest = Math.min(closest, waterGap(world, u.x, u.y));
      }
      expect(closest, `seed ${seed}`).toBeGreaterThanOrEqual(HALF_BODY - 1e-9);
    }
  });
});

/** The closest two riders stand, over the run, after the crowd has had time
 * to settle. */
function ridersClosest(seed: number, sides: number): number {
  const next = rng(seed);
  const world = bareWorld(2);
  const n = 6 + Math.floor(next() * 8);
  const riders = Array.from({length: n}, (_, i) =>
    man(
      world,
      20 + next() * 3,
      20 + next() * 3,
      samurai,
      sides === 1 ? 0 : i % 2,
    ),
  );
  const o = playMin(world.map);
  const orders: PlayerCommand[] =
    sides === 1
      ? [
          {
            playerId: 0,
            cmd: {
              kind: K.moveUnits,
              unitIds: riders.map(u => u.id),
              x: o + 22,
              y: o + 22,
              queue: false,
            },
          },
        ]
      : [];
  // Ticks each rider has stood without a walk. One that is on the move, or
  // has only just stopped, squeezes past (separation.ts), and is let to for
  // a moment; one that has stood a second has settled.
  const stood = riders.map(() => 0);
  let closest = Infinity;
  for (let t = 0; t < 400; t++) {
    tickWorld(world, t === 0 ? orders : []);
    riders.forEach((u, i) => {
      stood[i] = u.pathIdx < u.path.length ? 0 : stood[i]! + 1;
    });
    if (t < 100) continue;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = riders[i]!;
        const b = riders[j]!;
        if (a.hp <= 0 || b.hp <= 0) continue;
        if (stood[i]! < SETTLED || stood[j]! < SETTLED) continue;
        closest = Math.min(closest, Math.hypot(a.x - b.x, a.y - b.y));
      }
    }
  }
  return closest;
}

describe('a crowd of riders', () => {
  it('keeps a horse apart on one side', () => {
    for (let seed = 1; seed <= 30; seed++) {
      expect(ridersClosest(seed, 1), `seed ${seed}`).toBeGreaterThanOrEqual(
        HORSE_WIDTH - 0.15,
      );
    }
  });

  it('keeps a horse apart between two sides, in the fight', () => {
    for (let seed = 1; seed <= 30; seed++) {
      expect(ridersClosest(seed, 2), `seed ${seed}`).toBeGreaterThanOrEqual(
        HORSE_WIDTH - 0.15,
      );
    }
  });
});
