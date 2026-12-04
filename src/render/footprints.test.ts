import {describe, expect, it} from 'vitest';
import * as PathLevel from '../sim/ids/pathLevelEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {MapView} from '../sim/map.ts';
import {Fog} from './fog.ts';
import {
  FootprintPlanner,
  Footprints,
  GUESS_CYCLE,
  MAX_PRINTS_PER_STEP,
  type Footing,
} from './footprints.ts';

/** Half a guessed cycle: the ground between two footfalls of one unseen. */
const STRIDE = GUESS_CYCLE / 2;

interface Print {
  x: number;
  y: number;
  yaw: number;
  left: boolean;
  hoof: boolean;
}

/** Feed one frame of positions and collect what got stamped. */
function pass(
  planner: FootprintPlanner,
  units: readonly (readonly [number, number, number, Footing?])[],
): Print[] {
  const out: Print[] = [];
  planner.begin();
  for (const [id, x, y, footing] of units) {
    planner.advance(id, x, y, footing ?? null, (x2, y2, yaw, left, hoof) =>
      out.push({x: x2, y: y2, yaw, left, hoof}),
    );
  }
  planner.sweep();
  return out;
}

describe('footprint planner', () => {
  it('treats first sighting as a position, not a footfall', () => {
    const planner = new FootprintPlanner();
    expect(pass(planner, [[1, 10, 10]])).toHaveLength(0);
  });

  it('stamps one print per stride, feet alternating across the line', () => {
    const planner = new FootprintPlanner();
    pass(planner, [[1, 10, 10]]);
    // March north (+y) far enough for exactly three strides.
    const prints = pass(planner, [[1, 10, 10 + STRIDE * 3.2]]);
    expect(prints).toHaveLength(3);
    const along = prints.map(p => p.y).sort((a, b) => a - b);
    for (const [k, y] of along.entries())
      expect(y).toBeCloseTo(10 + STRIDE * (k + 1));
    // Latest first: the right foot, the left, the right.
    expect(prints.map(p => p.left)).toEqual([false, true, false]);
    // The left foot is on the walker's left: +x when heading +y.
    for (const p of prints) {
      expect(p.x > 10).toBe(p.left);
      expect(p.yaw).toBeCloseTo(0);
      expect(p.hoof).toBe(false);
    }
  });

  it('puts a foot down when and where the drawn gait does', () => {
    const planner = new FootprintPlanner();
    const footing = (phase: number): Footing => ({phase, cycle: 1, reach: 0.1});
    pass(planner, [[1, 10, 10, footing(3.8)]]);
    // A fifth of a cycle of ground brings the clock to 4.0: the left heel
    // comes down just as the unit gets there, a reach ahead of it.
    const [print, ...rest] = pass(planner, [[1, 10, 10.2, footing(4)]]);
    expect(rest).toHaveLength(0);
    expect(print!.left).toBe(true);
    expect(print!.y).toBeCloseTo(10.3);
    // No footfall between whole and half.
    expect(pass(planner, [[1, 10, 10.6, footing(4.4)]])).toHaveLength(0);
    // The right foot at the half, a quarter of the way through this step.
    const [right] = pass(planner, [[1, 10, 11, footing(4.8)]]);
    expect(right!.left).toBe(false);
    expect(right!.y).toBeCloseTo(10.7 + 0.1);
  });

  it('puts each hoof of a horse down at its own beat', () => {
    const planner = new FootprintPlanner();
    const footing = (phase: number): Footing => ({
      phase,
      cycle: 1,
      reach: 0,
      hooves: [
        {lands: 0, ahead: -0.2, left: 0.05},
        {lands: 0.25, ahead: 0.2, left: 0.05},
        {lands: 0.5, ahead: -0.2, left: -0.05},
        {lands: 0.75, ahead: 0.2, left: -0.05},
      ],
    });
    pass(planner, [[1, 10, 10, footing(2.1)]]);
    const prints = pass(planner, [[1, 10, 11, footing(3.1)]]);
    expect(prints).toHaveLength(4);
    expect(prints.every(p => p.hoof)).toBe(true);
    expect(prints.filter(p => p.left)).toHaveLength(2);
    // The hind left came down at 3.0, nine tenths of the way along.
    const hind = prints.find(p => p.left && p.y < 10.8)!;
    expect(hind.y).toBeCloseTo(10.9 - 0.2);
    expect(hind.x).toBeCloseTo(10.05);
  });

  it('leaves no print when a clip jumps back', () => {
    const planner = new FootprintPlanner();
    const footing = (phase: number): Footing => ({phase, cycle: 1, reach: 0});
    pass(planner, [[1, 10, 10, footing(5.9)]]);
    expect(pass(planner, [[1, 10, 10.3, footing(0.2)]])).toHaveLength(0);
  });

  it('lets a fighter shuffle in place without carpeting the ground', () => {
    const planner = new FootprintPlanner();
    pass(planner, [[1, 10, 10]]);
    let made = 0;
    for (let k = 0; k < 20; k++) {
      made += pass(planner, [[1, 10 + (k % 2) * 0.1, 10]]).length;
    }
    // Two tiles of shuffling: a footfall per stride of it, no more.
    expect(made).toBeLessThanOrEqual(Math.ceil(2 / STRIDE));
  });

  it('goes sparse on a long hop instead of carpeting it', () => {
    const planner = new FootprintPlanner();
    pass(planner, [[1, 10, 10]]);
    // Fast game speed: many strides of ground in a single frame.
    const prints = pass(planner, [[1, 10, 10 + STRIDE * 20]]);
    expect(prints).toHaveLength(MAX_PRINTS_PER_STEP);
    // The prints that do land trail right up to where the unit now stands.
    expect(Math.max(...prints.map(p => p.y))).toBeCloseTo(10 + STRIDE * 20);
  });

  it('shadows fogged marchers: no prints, and strides restart from there', () => {
    const planner = new FootprintPlanner();
    pass(planner, [[1, 10, 10]]);
    // Crosses the dark without a mark...
    planner.begin();
    planner.shadow(1, 20, 10);
    planner.sweep();
    // ...and emerging a half-stride later still isn't a footfall.
    expect(pass(planner, [[1, 20 + STRIDE / 2, 10]])).toHaveLength(0);
    expect(pass(planner, [[1, 20 + STRIDE * 1.5, 10]])).toHaveLength(1);
  });

  it('forgets a unit that vanishes, so reappearing is a fresh sighting', () => {
    const planner = new FootprintPlanner();
    pass(planner, [[1, 10, 10]]);
    pass(planner, []); // died, despawned, or filtered out
    expect(pass(planner, [[1, 30, 30]])).toHaveLength(0);
  });
});

describe('footprints on the ground', () => {
  const size = 16;
  function world(): MapView {
    const n = size * size;
    return {
      size,
      play: size,
      terrain: new Uint8Array(n),
      sea: new Uint8Array(n),
      node: new Uint8Array(n),
      blocked: new Uint8Array(n),
      pathLevel: new Uint8Array(n),
      buildingAt: new Int32Array(n).fill(-1),
      height: new Float32Array(n),
    };
  }
  /** Walk one unit east along row z from x0 and count the prints made. */
  function walk(map: MapView, z: number, x0 = 2, own = true): number {
    const prints = new Footprints(map, new Fog(size, 0));
    for (let step = 0; step < 2; step++) {
      prints.begin(1000 + step * 16);
      prints.walk(1, step === 0 ? x0 : x0 + 8, z, own);
      prints.end();
    }
    return prints.mesh.count;
  }

  it('prints on plain ground, a capped number per hop', () => {
    expect(walk(world(), 5.5)).toBeGreaterThan(0);
  });

  it('leaves no print on water, a building floor or a dry trail', () => {
    const water = world();
    water.terrain.fill(Terrain.water);
    expect(walk(water, 5.5)).toBe(0);
    const floor = world();
    floor.buildingAt.fill(3);
    expect(walk(floor, 5.5)).toBe(0);
    const trodden = world();
    for (let x = 0; x < size; x++)
      trodden.pathLevel[5 * size + x] = PathLevel.trail;
    expect(walk(trodden, 5.5)).toBe(0);
  });

  it('prints on a trail under snow, where it is trodden snow', () => {
    const map = world();
    for (let x = 0; x < size; x++)
      map.pathLevel[5 * size + x] = PathLevel.trail;
    const prints = new Footprints(map, new Fog(size, 0));
    prints.setWeather({snow: 1, snowfall: 0, wet: 0});
    prints.begin(1000);
    prints.walk(1, 2, 5.5, true);
    prints.end();
    prints.begin(1016);
    prints.walk(1, 10, 5.5, true);
    prints.end();
    expect(prints.mesh.count).toBeGreaterThan(0);
  });

  it('drops the prints a building later covers', () => {
    const map = world();
    const prints = new Footprints(map, new Fog(size, 0));
    prints.begin(1000);
    prints.walk(1, 2, 5.5, true);
    prints.end();
    prints.begin(1016);
    prints.walk(1, 4, 5.5, true);
    prints.end();
    const slots = prints.mesh.count;
    expect(slots).toBeGreaterThan(0);
    map.buildingAt.fill(1);
    prints.refresh(null);
    // They stay in the pool but are born in the far past: invisible.
    const birth = prints.mesh.geometry.getAttribute('aPrint');
    for (let i = 0; i < slots; i++) expect(birth.getX(i)).toBeLessThan(-1e8);
  });
});
