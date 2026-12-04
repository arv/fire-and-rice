/**
 * Where somebody who works out on the land is drawn while at it. The sim
 * stands a woodcutter, a quarry worker, a digger or a forester in the middle
 * of a tile beside the tree, the rock, the sand or the bare ground, four
 * metres or more from it, and says only which way that is and how far. The
 * view walks them up to it, to where their tool meets it (`WORK_SPOT` in
 * art/workClipsLand.ts). The sim never hears of it.
 */
import {OUTCROPS} from '../../tools/art/recipes/landscape.ts';
import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
import type {MapSnapshot} from '../protocol/messages.ts';
import * as Job from '../sim/ids/professionIdEnum.ts';
import type {ProfessionId} from '../sim/ids/types.ts';
import {bedSpot, nodesAt, saplingSpot, trunksOn} from './art/landscapePlan.ts';
import {WORK_SPOT, type LandStyle} from './art/workClipsLand.ts';

export interface GatherSpot {
  x: number;
  y: number;
  /** Toward the work, as the view turns people: 0 is south. */
  heading: number;
}

/** Something seen from above, in tiles: round, or an oval. */
interface Shape {
  x: number;
  z: number;
  /** How far from its middle its edge is, the way `from` (radians from due
   * south, as the view turns people). */
  edge(from: number): number;
}

/** What a trade works at on a tile. */
interface Work {
  style: LandStyle;
  /** What the tool may be brought to, and what else if there is no room at
   * any of those. */
  at: readonly Shape[];
  spare?: readonly Shape[];
  /** What nobody can stand in. */
  solid: readonly Shape[];
  /** How far inside the edge the tool meets it, in tiles. */
  inset: number;
  /**
   * The sides it may be worked at from, each a way from it (radians from due
   * south) and how far round to either hand of that: the nearest to where
   * its worker came from is taken.
   */
  sides: readonly Side[];
}

interface Side {
  from: number;
  within: number;
}

const DEGREES = Math.PI / 180;
/**
 * The camera looks north from above. What stands high hides whoever works at
 * it from behind, so a rock is worked at from its south side or beside it; a
 * crown hangs low and wide over its trunk and hides whoever is beside it too.
 * Whoever works at the ground hides the work with their own back if they
 * face away: a digger is seen side on, and a forester from the front.
 */
const TREE_SIDES = [{from: 0, within: 50 * DEGREES}];
const ROCK_SIDES = [{from: 0, within: 110 * DEGREES}];
const SAND_SIDES = [
  {from: 90 * DEGREES, within: 25 * DEGREES},
  {from: -90 * DEGREES, within: 25 * DEGREES},
];
const SAPLING_SIDES = [
  {from: 140 * DEGREES, within: 20 * DEGREES},
  {from: -140 * DEGREES, within: 20 * DEGREES},
];
/** Turns tried, to either side, for a place to stand that is clear. */
const ROUND = Array.from(
  {length: 25},
  (_, n) => (((n + 1) >> 1) * (n % 2 === 0 ? -1 : 1) * Math.PI) / 12,
);
/** How near anything solid somebody stands, in tiles: half their width. */
const BODY = 0.3 / METRES_PER_TILE;
/** How far into the bark the axe's edge bites, in tiles. */
const INTO_BARK = 0.03 / METRES_PER_TILE;
/** A boulder's face leans back from its foot, and the pick's point goes a
 * little into it: this far inside its outline, in tiles. */
const INTO_ROCK = 0.25 / METRES_PER_TILE;
/** How far inside the edge of a bed its sand lies thick, in tiles (the bed
 * in tools/art/recipes/landscape.ts thins out over 3.6 m). */
const BED = 3.6 / METRES_PER_TILE;
const INTO_SAND = 1.6 / METRES_PER_TILE;

/** An angle as one between a half turn back and a half turn on. */
function wrap(angle: number): number {
  return angle - Math.round(angle / (2 * Math.PI)) * 2 * Math.PI;
}

function round(at: {x: number; z: number}, radius: number): Shape {
  return {x: at.x, z: at.z, edge: () => radius};
}

/** The outcrop on a tile: its boulders, and those of them that stand
 * higher than the pick's blow. */
function outcrop(
  map: MapSnapshot,
  idx: number,
): Pick<Work, 'at' | 'spare' | 'solid'> {
  const [rock] = nodesAt(map, idx);
  if (!rock) return {at: [], solid: []};
  const cos = Math.cos(rock.turn);
  const sin = Math.sin(rock.turn);
  const k = rock.scale / METRES_PER_TILE;
  const at: Shape[] = [];
  const spare: Shape[] = [];
  const solid: Shape[] = [];
  for (const b of OUTCROPS.get(rock.key) ?? []) {
    const [a, c] = b.half;
    const turn = rock.turn + b.turn;
    const shape: Shape = {
      x: rock.x + (b.x * cos + b.z * sin) * k,
      z: rock.z + (b.z * cos - b.x * sin) * k,
      edge(from) {
        // The way `from` is (sin, cos) in x and z; in the oval's own space
        // its length lies along x.
        const along = Math.sin(from - turn);
        const across = Math.cos(from - turn);
        return k / Math.hypot(along / a, across / c);
      },
    };
    solid.push(shape);
    const high = b.height * rock.scale > WORK_SPOT.pick[1] + 0.15;
    (high ? at : spare).push(shape);
  }
  return {at, spare, solid};
}

function workAt(
  map: MapSnapshot,
  profession: ProfessionId,
  idx: number,
): Work | null {
  const x = idx % map.size;
  const y = (idx / map.size) | 0;
  switch (profession) {
    case Job.woodcutter: {
      // The taller of the two trees is felled; the other is only in the
      // way. Each is where its bark is at the height of the blow.
      const [first = [], ...rest] = trunksOn(map, idx, WORK_SPOT.chop[1]);
      return {
        style: 'chop',
        at: first,
        solid: [...first, ...rest.flat()],
        inset: INTO_BARK,
        sides: TREE_SIDES,
      };
    }
    case Job.quarryWorker:
      return {
        style: 'pick',
        ...outcrop(map, idx),
        inset: INTO_ROCK,
        sides: ROCK_SIDES,
      };
    case Job.digger:
      return {
        style: 'dig',
        at: [round(bedSpot(x, y), BED)],
        solid: [],
        inset: INTO_SAND,
        sides: SAND_SIDES,
      };
    case Job.forester:
      // Where the sapling will stand.
      return {
        style: 'plant',
        at: [round(saplingSpot(x, y), 0)],
        solid: [],
        inset: 0,
        sides: SAPLING_SIDES,
      };
    default:
      return null;
  }
}

/**
 * Where a unit of this trade at (x, y) is drawn working at what lies `dist`
 * tiles off the way `look` (as the sim turns people: 0 is south): on the side
 * of it they came from, or round to where the camera sees them and nothing
 * else stands, as far off as their tool reaches, and turned so that the tool
 * comes down on it. Null for a trade that does not work out on the land, or
 * with nothing there to work at.
 */
export function gatherSpot(
  map: MapSnapshot,
  profession: ProfessionId,
  x: number,
  y: number,
  look: number,
  dist: number,
): GatherSpot | null {
  const tx = Math.floor(x + Math.sin(look) * dist);
  const ty = Math.floor(y + Math.cos(look) * dist);
  if (tx < 0 || ty < 0 || tx >= map.size || ty >= map.size) return null;
  const work = workAt(map, profession, ty * map.size + tx);
  if (!work) return null;
  // The tool meets the work a little to one side of straight ahead, so the
  // work is turned to by as much.
  const [left, , ahead] = WORK_SPOT[work.style];
  const tool = Math.hypot(left, ahead) / METRES_PER_TILE;
  const aside = Math.atan2(left, ahead);
  const far = (s: Shape): number => Math.hypot(x - s.x, y - s.z);
  const came = (s: Shape): number => Math.atan2(x - s.x, y - s.z);
  // The nearest first.
  const nearest = [work.at, work.spare ?? []].flatMap(shapes =>
    [...shapes].sort(
      (a, b) => far(a) - a.edge(came(a)) - (far(b) - b.edge(came(b))),
    ),
  );
  for (const shape of nearest) {
    // The side nearest to where it came from, and round from there.
    const [side] = [...work.sides].sort(
      (a, b) =>
        Math.abs(wrap(came(shape) - a.from)) -
        Math.abs(wrap(came(shape) - b.from)),
    );
    for (const turn of ROUND) {
      const off = wrap(came(shape) + turn - side!.from);
      const from =
        side!.from + Math.max(-side!.within, Math.min(side!.within, off));
      const reach = shape.edge(from) - work.inset + tool;
      const sx = shape.x + Math.sin(from) * reach;
      const sy = shape.z + Math.cos(from) * reach;
      const clear = work.solid.every(s => {
        const off = Math.hypot(sx - s.x, sy - s.z);
        return off >= s.edge(Math.atan2(sx - s.x, sy - s.z)) + BODY;
      });
      if (clear) return {x: sx, y: sy, heading: from + Math.PI - aside};
    }
  }
  return null;
}
