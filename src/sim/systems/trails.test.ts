import {describe, expect, it} from 'vitest';
import {tileIdx} from '../../shared/grid.ts';
import {Rng} from '../../shared/rng.ts';
import {TRAIL_PASS_TICKS, WEAR_AT, WEAR_KEEPS} from '../defs/trails.ts';
import * as PathLevel from '../ids/pathLevelEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {playMin} from '../map.ts';
import {bareWorld} from '../testUtils.ts';
import {spawnUnit} from '../world.ts';
import {isWalking, movementSystem, walkRoute} from './movement.ts';

/** From one end to the other, in tiles from the play square's corner. */
type Walk = readonly [ax: number, ay: number, bx: number, by: number];

/**
 * Two settlers walk back and forth, each between its own two places, the
 * second setting out `later` ticks after the first. Only walking and the
 * trails run. Returns how many trail tiles each column holds at the end,
 * over the columns well clear of the places themselves.
 */
function trailsPerColumn(first: Walk, second: Walk, later: number): number[] {
  const world = bareWorld();
  const {map} = world;
  const m = playMin(map);
  const at = (x: number, y: number): number => tileIdx(m + x, m + y, map.size);
  const walkers = [first, second].map(([ax, ay, bx, by]) => ({
    ends: [at(ax, ay), at(bx, by)],
    unit: null as ReturnType<typeof spawnUnit> | null,
    spot: [m + ax + 0.5, m + ay + 0.5] as const,
    to: 1,
  }));
  const movement = movementSystem();
  const rng = new Rng(1);
  // For 48 fadings: eight minutes at the walk the trails were tuned to, and
  // as many comings and goings at any other.
  for (let tick = 0; tick < TRAIL_PASS_TICKS * 48; tick++) {
    world.tick = tick;
    walkers.forEach((w, n) => {
      if (tick < n * later) return;
      w.unit ??= spawnUnit(world, UnitTypeId.settler, 0, ...w.spot);
      if (isWalking(w.unit)) return;
      walkRoute(world, w.unit, w.ends[w.to]!);
      w.to = 1 - w.to;
    });
    movement.tick!(world, rng);
  }
  const columns: number[] = [];
  for (let x = first[0] + 4; x <= first[2] - 4; x++) {
    let worn = 0;
    for (let y = 0; y < map.play; y++) {
      if (map.pathLevel[at(x, y)]! >= PathLevel.trail) worn++;
    }
    columns.push(worn);
  }
  return columns;
}

describe('trails', () => {
  // The second sets out once the first has worn a track.
  const later = TRAIL_PASS_TICKS * 18;

  it.each<[string, Walk, Walk]>([
    ['side by side', [5, 5, 25, 5], [5, 7, 25, 7]],
    ['aslant', [5, 5, 25, 11], [5, 7, 25, 13]],
  ])(
    'bring two walkers between neighbouring places onto one track: %s',
    (_, first, second) => {
      const columns = trailsPerColumn(first, second, later);
      expect(columns).toEqual(columns.map(() => 1));
    },
  );

  it('leave walkers far apart on tracks of their own', () => {
    const columns = trailsPerColumn([5, 5, 25, 5], [5, 13, 25, 13], later);
    expect(columns).toEqual(columns.map(() => 2));
  });

  /** The level of a tile walked `walks` times at once, at each fading. */
  function levelsAfter(walks: number, fadings: number): number[] {
    const world = bareWorld();
    const tile = tileIdx(
      playMin(world.map) + 5,
      playMin(world.map) + 5,
      world.map.size,
    );
    world.map.wear[tile] = walks;
    const movement = movementSystem();
    const levels: number[] = [];
    for (let n = 1; n <= fadings; n++) {
      world.tick = TRAIL_PASS_TICKS * n;
      movement.tick!(world, new Rng(1));
      levels.push(world.map.pathLevel[tile]!);
    }
    return levels;
  }

  it('show a way walked a few times as a faint track that fades', () => {
    const levels = levelsAfter(4, 20);
    expect(levels[0]).toBe(PathLevel.faint);
    expect(levels.at(-1)).toBe(PathLevel.none);
    // Once gone it does not come back.
    expect(levels).toEqual([...levels].sort((a, b) => b - a));
  });

  it('leave one walk there and back no track at all', () => {
    expect(levelsAfter(2, 3)).toEqual([0, 0, 0]);
  });

  it('wear a much walked trail in further, and let it go by the same steps', () => {
    const levels = levelsAfter(WEAR_AT[PathLevel.beaten]! * 1.2, 60);
    expect(levels[0]).toBe(PathLevel.beaten);
    expect(new Set(levels)).toEqual(
      new Set([
        PathLevel.beaten,
        PathLevel.trail,
        PathLevel.faint,
        PathLevel.none,
      ]),
    );
    expect(levels).toEqual([...levels].sort((a, b) => b - a));
  });

  it('hold a level below the wear that earned it, so none flickers', () => {
    for (const level of [PathLevel.faint, PathLevel.trail, PathLevel.beaten]) {
      expect(WEAR_KEEPS[level]).toBeLessThan(WEAR_AT[level]!);
    }
  });
});
