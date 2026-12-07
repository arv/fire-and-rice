import {describe, expect, it} from 'vitest';
import {tileIdx} from '../shared/grid.ts';
import {Rng} from '../shared/rng.ts';
import * as PathLevel from './ids/pathLevelEnum.ts';
import * as Terrain from './ids/terrainIdEnum.ts';
import {playMin} from './map.ts';
import {findPath} from './path.ts';
import {
  buildField,
  costsOf,
  fieldTo,
  reachWithout,
  routeTo,
  travelCost,
  UNREACHABLE,
} from './routing.ts';
import {bareWorld} from './testUtils.ts';
import {tileChanged, type World} from './world.ts';

function setTerrain(world: World, x: number, y: number, terrain: number): void {
  const i = tileIdx(x, y, world.map.size);
  world.map.terrain[i] = terrain;
  tileChanged(world, i);
}

describe('travel-time fields', () => {
  const at = (world: World, x: number, y: number): number =>
    tileIdx(playMin(world.map) + x, playMin(world.map) + y, world.map.size);

  it('count straight and diagonal steps on open ground', () => {
    const world = bareWorld();
    const target = at(world, 10, 10);
    expect(travelCost(world, at(world, 10, 10), target)).toBe(0);
    expect(travelCost(world, at(world, 15, 10), target)).toBe(50);
    expect(travelCost(world, at(world, 13, 13), target)).toBe(42);
  });

  it('send a walker the way findPath would, around a wall', () => {
    const world = bareWorld();
    const m = playMin(world.map);
    for (let y = 2; y < 20; y++)
      setTerrain(world, m + 10, m + y, Terrain.water);
    const from = at(world, 5, 10);
    const target = at(world, 15, 10);
    const route = routeTo(world, from, target)!;
    const star = findPath(world.map, m + 5, m + 10, m + 15, m + 10)!;
    expect(route.at(-1)).toBe(target);
    expect(route.length).toBe(star.length);
    expect(route.every(i => !world.map.blocked[i])).toBe(true);
  });

  it('tell what can still be walked to with tiles shut', () => {
    const world = bareWorld();
    const m = playMin(world.map);
    // A wall of water with one gap in it.
    for (let y = 0; y < world.map.play; y++) {
      if (y !== 10) setTerrain(world, m + 10, m + y, Terrain.water);
    }
    const gap = at(world, 10, 10);
    const near = at(world, 5, 10);
    const far = at(world, 15, 10);
    const open = reachWithout(world, [near], []);
    expect([open[near], open[gap], open[far]]).toEqual([1, 1, 1]);
    // Water is walked to with nothing shut no more than with something.
    expect(open[at(world, 10, 5)]).toBe(0);
    const shut = reachWithout(world, [near], [gap]);
    expect([shut[near], shut[gap], shut[far]]).toEqual([1, 0, 0]);
    // From either side of it.
    const both = reachWithout(world, [near, far], [gap]);
    expect([both[near], both[gap], both[far]]).toEqual([1, 0, 1]);
    // Nobody sets out from a shut tile.
    expect(reachWithout(world, [gap], [gap]).some(v => v !== 0)).toBe(false);
  });

  it('say when there is no way', () => {
    const world = bareWorld();
    const m = playMin(world.map);
    for (let y = 0; y < world.map.play; y++) {
      setTerrain(world, m + 10, m + y, Terrain.water);
    }
    const target = at(world, 15, 10);
    expect(travelCost(world, at(world, 5, 10), target)).toBe(UNREACHABLE);
    expect(routeTo(world, at(world, 5, 10), target)).toBeNull();
  });

  it('prefer a trail, and follow the map when it changes', () => {
    const world = bareWorld();
    const m = playMin(world.map);
    const target = at(world, 30, 10);
    const bare = travelCost(world, at(world, 5, 10), target);
    for (let x = 5; x <= 30; x++) {
      const i = at(world, x, 12);
      world.map.pathLevel[i] = PathLevel.trail;
      tileChanged(world, i);
    }
    const trodden = travelCost(world, at(world, 5, 10), target);
    expect(trodden).toBeLessThan(bare);
    const route = routeTo(world, at(world, 5, 10), target)!;
    expect(route.some(i => ((i / world.map.size) | 0) === m + 12)).toBe(true);
  });

  it('count worn ground for more the more worn it is', () => {
    const cost = (level: number): number => {
      const world = bareWorld();
      for (let x = 6; x <= 30; x++) {
        world.map.pathLevel[at(world, x, 10)] = level;
      }
      return travelCost(world, at(world, 5, 10), at(world, 30, 10));
    };
    const costs = [
      PathLevel.none,
      PathLevel.faint,
      PathLevel.trail,
      PathLevel.beaten,
    ].map(cost);
    expect(costs).toEqual([...costs].sort((a, b) => b - a));
    expect(new Set(costs).size).toBe(4);
  });

  it('bend half as sharply as the grid would have them', () => {
    const world = bareWorld();
    const {size} = world.map;
    const from = at(world, 10, 10);
    const target = at(world, 40, 16);
    const route = routeTo(world, from, target)!;
    // As short as any way there is: six steps aslant among thirty.
    expect(route.length).toBe(30);
    // Not six aslant in a row and then along, a turn of 45 degrees: every
    // slanting step has a straight one after it, a slope of one in two.
    const aslant = [from, ...route]
      .slice(0, -1)
      .map((tile, n) => ((route[n]! / size) | 0) !== ((tile / size) | 0));
    expect(aslant.filter(Boolean).length).toBe(6);
    expect(aslant.some((slant, n) => slant && aslant[n + 1])).toBe(false);
  });

  it('bring everybody bound for one place onto the same lines', () => {
    const world = bareWorld();
    const target = at(world, 40, 16);
    const route = routeTo(world, at(world, 10, 10), target)!;
    // From anywhere along the way, the rest of the way is the same.
    for (const n of [3, 11, 20]) {
      expect(routeTo(world, route[n]!, target)).toEqual(route.slice(n + 1));
    }
    // One who starts two tiles to the side falls in before the end, and
    // from there walks the same tiles.
    const beside = routeTo(world, at(world, 10, 12), target)!;
    const joins = beside.findIndex(i => route.includes(i));
    expect(joins).toBeGreaterThan(0);
    expect(beside.slice(joins)).toEqual(
      route.slice(route.indexOf(beside[joins]!)),
    );
    expect(beside.length - joins).toBeGreaterThan(5);
  });

  it('are the same kept or rebuilt', () => {
    const world = bareWorld();
    const target = at(world, 20, 20);
    fieldTo(world, target);
    setTerrain(
      world,
      playMin(world.map) + 18,
      playMin(world.map) + 20,
      Terrain.mountain,
    );
    const kept = fieldTo(world, target).slice();
    world.cache.clear();
    expect(fieldTo(world, target)).toEqual(kept);
  });

  it('are right however long they were left unread', () => {
    // A field catches up on what changed only when it is read: after a few
    // changes by repair, after very many by being built or let go.
    const world = bareWorld();
    const {map} = world;
    const target = at(world, 30, 30);
    const other = at(world, 2, 2);
    let changed = 0;
    for (const unread of [1, 5, 40, 70, 200]) {
      fieldTo(world, target);
      for (let n = 0; n < unread; n++, changed++) {
        const i = at(world, 10 + (changed % 20), 10 + ((changed / 20) | 0));
        map.pathLevel[i] = PathLevel.trail;
        tileChanged(world, i);
        // Reading anything else makes the change count.
        fieldTo(world, other);
      }
      const {ortho, diag} = costsOf(map);
      expect(fieldTo(world, target), `${unread} unread`).toEqual(
        buildField(map.size, ortho, diag, target),
      );
    }
  });

  it('stay exactly right as they are repaired, whatever changes', () => {
    // The rule derived() lives by: a field patched in place must equal one
    // built from nothing, or a loaded world would walk differently.
    const world = bareWorld(1, 64, 3);
    const {map} = world;
    const m = playMin(map);
    const rng = new Rng(99);
    const tile = (): number =>
      tileIdx(m + rng.int(40), m + rng.int(40), map.size);
    const change = (i: number): void => {
      const roll = rng.next();
      if (roll < 0.35) map.terrain[i] = Terrain.water;
      else if (roll < 0.55) map.terrain[i] = Terrain.flat;
      else if (roll < 0.62) map.terrain[i] = Terrain.mountain;
      // These two cost the same straight and differ only aslant.
      else if (roll < 0.72) map.terrain[i] = Terrain.forest;
      else if (roll < 0.8) map.terrain[i] = Terrain.hillside;
      else {
        // Trails come and go too.
        map.pathLevel[i] = (map.pathLevel[i]! + 1) % (PathLevel.beaten + 1);
      }
      tileChanged(world, i);
    };
    for (let n = 0; n < 300; n++) change(tile());
    const targets: number[] = [];
    while (targets.length < 12) {
      const i = tile();
      if (!map.blocked[i]) targets.push(i);
    }
    for (const t of targets) fieldTo(world, t);
    for (let round = 0; round < 600; round++) {
      // Mostly one tile at a time, as in play; sometimes a handful.
      const many = rng.next() < 0.1 ? 2 + rng.int(8) : 1;
      const picked = [tile()];
      while (picked.length < many) picked.push(picked.at(-1)! + 1);
      for (const i of picked) change(i);
      const target = targets[round % targets.length]!;
      const check = [target, targets[(round + 5) % targets.length]!];
      const kept = check.map(t => fieldTo(world, t).slice());
      const {ortho, diag} = costsOf(map);
      check.forEach((t, k) => {
        const fresh = buildField(map.size, ortho, diag, t);
        // Compared by hand: the matcher's own deep compare takes seconds.
        const wrong = fresh.findIndex((cost, i) => cost !== kept[k]![i]);
        expect(wrong, `round ${round}, target ${t}, tile ${wrong}`).toBe(-1);
      });
    }
  });
});
