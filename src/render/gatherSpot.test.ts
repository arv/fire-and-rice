import {describe, expect, it} from 'vitest';
import {OUTCROPS} from '../../tools/art/recipes/landscape.ts';
import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
import {unitRow} from '../protocol/snapshot.ts';
import {tileIdx} from '../shared/grid.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Job from '../sim/ids/professionIdEnum.ts';
import type {NodeId, ProfessionId} from '../sim/ids/types.ts';
import * as Action from '../sim/ids/unitActionEnum.ts';
import {blankMap, type GameMap} from '../sim/map.ts';
import type {Unit} from '../sim/world.ts';
import {bedSpot, nodesAt, saplingSpot, trunksOn} from './art/landscapePlan.ts';
import {WORK_SPOT, type LandStyle} from './art/workClipsLand.ts';
import {gatherSpot} from './gatherSpot.ts';

/** Tiles to try: what stands on a tile differs from one to the next. */
const TILES = [
  [20, 20],
  [21, 27],
  [9, 14],
  [30, 11],
  [16, 33],
  [25, 5],
] as const;

/** Every tile beside the one worked at, corners too. */
const BESIDE = [-1, 0, 1]
  .flatMap(dx => [-1, 0, 1].map(dy => [dx, dy] as const))
  .filter(([dx, dy]) => dx !== 0 || dy !== 0);

const STYLE: Partial<Record<ProfessionId, LandStyle>> = {
  [Job.woodcutter]: 'chop',
  [Job.quarryWorker]: 'pick',
  [Job.digger]: 'dig',
  [Job.forester]: 'plant',
};

const metres = (tiles: number): number => tiles * METRES_PER_TILE;

/** A map with `node` on each of the tiles tried. */
function land(node: NodeId): GameMap {
  const map = blankMap(40);
  for (const [x, y] of TILES) map.node[tileIdx(x, y, map.size)] = node;
  return map;
}

/**
 * Where the view stands somebody whom the sim has in the middle of the tile
 * (dx, dy) from the one worked at, told as the sim tells it, in a byte each
 * for the way and the distance; and where its tool then meets the work:
 * `WORK_SPOT` before it.
 */
function stood(
  map: GameMap,
  profession: ProfessionId,
  [tx, ty]: readonly [number, number],
  [dx, dy]: readonly [number, number],
) {
  const x = tx + dx + 0.5;
  const y = ty + dy + 0.5;
  const row = unitRow({
    x,
    y,
    lookX: tx + 0.5,
    lookY: ty + 0.5,
    action: Action.work,
    hp: 1,
    maxHp: 1,
  } as Unit);
  const look = (row.facing / 256) * Math.PI * 2;
  const spot = gatherSpot(map, profession, x, y, look, row.targetDist / 8)!;
  const [left, , ahead] = WORK_SPOT[STYLE[profession]!].map(
    m => m / METRES_PER_TILE,
  );
  const sin = Math.sin(spot.heading);
  const cos = Math.cos(spot.heading);
  // Ahead is the way it faces; its left is a quarter turn on from there.
  const tool = {
    x: spot.x + sin * ahead! + cos * left!,
    y: spot.y + cos * ahead! - sin * left!,
  };
  return {spot, tool, from: {x, y}};
}

/** Every way of coming to every tile tried. */
function each(
  map: GameMap,
  profession: ProfessionId,
  check: (
    at: ReturnType<typeof stood>,
    tile: readonly [number, number],
  ) => void,
): void {
  for (const tile of TILES) {
    for (const side of BESIDE) check(stood(map, profession, tile, side), tile);
  }
}

describe('where somebody who works out on the land stands', () => {
  it('is nowhere of its own for a trade that works at home', () => {
    const map = land(Node.tree);
    expect(gatherSpot(map, Job.smith, 21.5, 20.5, 0, 1)).toBeNull();
    expect(gatherSpot(map, Job.none, 21.5, 20.5, 0, 1)).toBeNull();
  });

  it('is nowhere of its own with no rock there to quarry', () => {
    expect(
      gatherSpot(land(Node.none), Job.quarryWorker, 21.5, 20.5, -1.57, 1),
    ).toBeNull();
  });

  it('bites the axe into the bark of the taller tree, from every side', () => {
    const map = land(Node.tree);
    each(map, Job.woodcutter, ({spot, tool}, [x, y]) => {
      const [tall, ...rest] = trunksOn(
        map,
        tileIdx(x, y, map.size),
        WORK_SPOT.chop[1],
      );
      // 3 cm inside the bark of one of its stems, as that is drawn on the
      // side the axe comes from.
      const bitten = tall!.filter(t => {
        const off = Math.hypot(tool.x - t.x, tool.y - t.z);
        const bark = t.edge(Math.atan2(tool.x - t.x, tool.y - t.z));
        return Math.abs(metres(bark - off) - 0.03) < 0.005;
      });
      expect(bitten).toHaveLength(1);
      // And stands in no stem of either tree.
      for (const t of [...tall!, ...rest.flat()]) {
        const clear =
          Math.hypot(spot.x - t.x, spot.y - t.z) -
          t.edge(Math.atan2(spot.x - t.x, spot.y - t.z));
        expect(metres(clear)).toBeGreaterThan(0.29);
      }
    });
  });

  it('fells from the camera’s side of the stem, facing it', () => {
    const map = land(Node.tree);
    each(map, Job.woodcutter, ({spot, tool}, [x, y]) => {
      const [tall] = trunksOn(map, tileIdx(x, y, map.size), WORK_SPOT.chop[1]);
      const [stem] = [...tall!].sort(
        (a, b) =>
          Math.hypot(tool.x - a.x, tool.y - a.z) -
          Math.hypot(tool.x - b.x, tool.y - b.z),
      );
      const far = Math.hypot(spot.x - stem!.x, spot.y - stem!.z);
      // South of the stem, and no more than 50 degrees round from there.
      expect((spot.y - stem!.z) / far).toBeGreaterThan(Math.cos(0.88));
      // The stem is before it, within a twelfth of a turn of straight
      // ahead.
      const ahead =
        (Math.sin(spot.heading) * (stem!.x - spot.x) +
          Math.cos(spot.heading) * (stem!.z - spot.y)) /
        far;
      expect(ahead).toBeGreaterThan(Math.cos(Math.PI / 6));
    });
  });

  it('lands the pick on a boulder of either outcrop, and stands in none', () => {
    const map = land(Node.rock);
    const kinds = new Set<string>();
    each(map, Job.quarryWorker, ({spot, tool}, [x, y]) => {
      const [rock] = nodesAt(map, tileIdx(x, y, map.size));
      kinds.add(rock!.key);
      const cos = Math.cos(rock!.turn);
      const sin = Math.sin(rock!.turn);
      const k = rock!.scale / METRES_PER_TILE;
      /** How far a place is from a boulder's middle, as a share of the way
       * to its edge, and in tiles past it. */
      const boulders = OUTCROPS.get(rock!.key)!.map(b => {
        const x = rock!.x + (b.x * cos + b.z * sin) * k;
        const z = rock!.z + (b.z * cos - b.x * sin) * k;
        const turn = rock!.turn + b.turn;
        return {
          z,
          height: b.height * rock!.scale,
          off(p: {x: number; y: number}) {
            // Into the oval's own space, where its length lies along x.
            const along =
              (p.x - x) * Math.cos(turn) - (p.y - z) * Math.sin(turn);
            const across =
              (p.x - x) * Math.sin(turn) + (p.y - z) * Math.cos(turn);
            const share = Math.hypot(
              along / (b.half[0] * k),
              across / (b.half[1] * k),
            );
            const far = Math.hypot(p.x - x, p.y - z);
            return {share, past: far - far / share};
          },
        };
      });
      // The point is inside the outline of a boulder that stands higher
      // than the blow, between a quarter and half a metre in.
      const struck = boulders.filter(b => {
        const {share, past} = b.off(tool);
        return (
          b.height > WORK_SPOT.pick[1] &&
          share < 1 &&
          metres(-past) < 0.5 &&
          metres(-past) > 0.2
        );
      });
      expect(struck.length).toBeGreaterThan(0);
      for (const b of boulders) {
        expect(metres(b.off(spot).past)).toBeGreaterThan(0.29);
      }
      // Not behind what it strikes, from the camera: no more than 110
      // degrees round from due south of it.
      const seen = struck.some(b => {
        const south = spot.y - b.z;
        return south > 0 || b.off(spot).share > 1.9 || south > -0.35;
      });
      expect(seen).toBe(true);
    });
    expect(kinds).toEqual(new Set(['rock1', 'rock2']));
  });

  it('digs well inside the bed, seen side on', () => {
    const map = land(Node.ironSand);
    each(map, Job.digger, ({spot, tool, from}, [x, y]) => {
      const bed = bedSpot(x, y);
      // The bed thins out some three metres from its middle.
      const off = metres(Math.hypot(tool.x - bed.x, tool.y - bed.z));
      expect(off).toBeGreaterThan(1.5);
      expect(off).toBeLessThan(2.3);
      // East or west of the bed's middle, within 25 degrees of level with
      // it, and on the side it came from.
      const dx = spot.x - bed.x;
      expect(Math.abs(spot.y - bed.z) / Math.abs(dx)).toBeLessThan(
        Math.tan(0.45),
      );
      if (Math.abs(from.x - bed.x) > 0.5) {
        expect(Math.sign(dx)).toBe(Math.sign(from.x - bed.x));
      }
    });
  });

  it('sets the sapling where the young tree will stand', () => {
    const map = land(Node.none);
    each(map, Job.forester, ({spot, tool}, [x, y]) => {
      const tree = saplingSpot(x, y);
      expect(metres(Math.hypot(tool.x - tree.x, tool.y - tree.z))).toBeLessThan(
        0.01,
      );
      // And faces the camera over it: it stands north of it.
      expect(spot.y).toBeLessThan(tree.z);
    });
  });
});
