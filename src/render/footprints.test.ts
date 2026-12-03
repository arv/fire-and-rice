import {describe, expect, it} from 'vitest';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {MapView} from '../sim/map.ts';
import {Fog} from './fog.ts';
import {
  FootprintPlanner,
  Footprints,
  MAX_PRINTS_PER_STEP,
  STRIDE,
  WALK_CYCLE,
} from './footprints.ts';

interface Print {
  x: number;
  y: number;
  yaw: number;
  side: number;
}

/** Feed one publish worth of positions and collect what got stamped. */
function pass(
  planner: FootprintPlanner,
  units: readonly (readonly [number, number, number])[],
): Print[] {
  const out: Print[] = [];
  planner.begin();
  for (const [id, x, y] of units) {
    planner.advance(id, x, y, (x2, y2, yaw, side) =>
      out.push({x: x2, y: y2, yaw, side}),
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
    // March east far enough for exactly three strides.
    const prints = pass(planner, [[1, 10 + STRIDE * 3.2, 10]]);
    expect(prints).toHaveLength(3);
    for (const [k, p] of prints.entries())
      expect(p.x).toBeCloseTo(10 + STRIDE * (k + 1));
    expect(prints.map(p => p.side)).toEqual([1, -1, 1]);
    // Heading east: the same yaw convention the unit models turn by.
    for (const p of prints) expect(p.yaw).toBeCloseTo(Math.atan2(1, 0));
  });

  it('lets a fighter shuffle in place without stamping', () => {
    const planner = new FootprintPlanner();
    pass(planner, [[1, 10, 10]]);
    for (let k = 0; k < 20; k++) {
      expect(pass(planner, [[1, 10 + (k % 2) * 0.1, 10]])).toHaveLength(0);
    }
  });

  it('goes sparse on a long hop instead of carpeting it', () => {
    const planner = new FootprintPlanner();
    pass(planner, [[1, 10, 10]]);
    // Fast game speed: many strides of ground in a single publish.
    const prints = pass(planner, [[1, 10, 10 + STRIDE * 20]]);
    expect(prints).toHaveLength(MAX_PRINTS_PER_STEP);
    // The prints that do land trail right up to where the unit now stands.
    expect(prints.at(-1)!.y).toBeCloseTo(10 + STRIDE * 20);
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

  it('keeps its stride to the art walk cycle', () => {
    expect(STRIDE).toBeCloseTo(WALK_CYCLE / 2);
  });

  it('prints on plain ground, a capped number per hop', () => {
    expect(walk(world(), 5.5)).toBeGreaterThan(0);
  });

  it('leaves no print on water, a building floor or a path', () => {
    const water = world();
    water.terrain.fill(Terrain.water);
    expect(walk(water, 5.5)).toBe(0);
    const floor = world();
    floor.buildingAt.fill(3);
    expect(walk(floor, 5.5)).toBe(0);
    const trodden = world();
    for (let x = 0; x < size; x++) trodden.pathLevel[5 * size + x] = 1;
    expect(walk(trodden, 5.5)).toBe(0);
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
    const birth = prints.mesh.geometry.getAttribute('aBirth');
    for (let i = 0; i < slots; i++) expect(birth.getX(i)).toBeLessThan(-1e8);
  });
});
