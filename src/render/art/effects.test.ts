import * as THREE from 'three';
import {describe, expect, it, vi} from 'vitest';
import * as PathLevel from '../../sim/ids/pathLevelEnum.ts';
import * as Terrain from '../../sim/ids/terrainIdEnum.ts';
import {blankMap} from '../../sim/map.ts';
import {Fog} from '../fog.ts';
import {Footprints, type KickFn} from '../footprints.ts';
import {blowsOf, passes} from './blows.ts';
import {workStyles} from './clips.ts';
import {Effects} from './effects.ts';
import {SlotRing} from './slotRing.ts';

const NAMES = ['a', 'b', 'c', 'd'] as const;
const four = (n: number) => [n, n, n, n] as const;

describe('a ring of particles', () => {
  const ring = (capacity: number) => {
    const geometry = new THREE.InstancedBufferGeometry();
    return {geometry, ring: new SlotRing(geometry, capacity, NAMES)};
  };

  it('draws nothing before the first and nothing once the last is over', () => {
    const {geometry, ring: r} = ring(8);
    r.time(0);
    expect(geometry.instanceCount).toBe(0);
    r.add(3, four(1), four(1), four(1), four(1));
    r.add(2, four(2), four(2), four(2), four(2));
    r.time(2.9);
    expect(geometry.instanceCount).toBe(2);
    r.time(3);
    expect(geometry.instanceCount).toBe(0);
  });

  it('writes over the oldest when full, and never grows', () => {
    const {geometry, ring: r} = ring(3);
    for (let n = 1; n <= 5; n++) r.add(9, four(n), four(n), four(n), four(n));
    r.time(0);
    expect(geometry.instanceCount).toBe(3);
    const a = geometry.getAttribute('a');
    expect([a.getX(0), a.getX(1), a.getX(2)]).toEqual([4, 5, 3]);
  });
});

describe('the moment a blow lands', () => {
  it('is passed once a cycle, however the frames fall', () => {
    for (const step of [0.013, 0.1, 0.37]) {
      let landed = 0;
      let at = 0;
      for (; at < 10; at += step) if (passes(at, at + step, 0.86)) landed++;
      expect(landed).toBe(Math.floor(at - 0.86) + 1);
    }
  });

  it('is not passed while the clip stands still', () => {
    expect(passes(0.86, 0.86, 0.86)).toBe(false);
  });

  it('is known for each trade that strikes at something', () => {
    const strikes = (key: string) => blowsOf(workStyles(key)[0])?.throws;
    expect(strikes('woodcutter')).toBe('wood');
    expect(strikes('quarryWorker')).toBe('stone');
    expect(strikes('digger')).toBe('sand');
    expect(strikes('forester')).toBe('earth');
    expect(strikes('builder')).toBe('sawdust');
    expect(strikes('smith')).toBe('anvil');
    expect(strikes('swordsmith')).toBe('blade');
    expect(strikes('miller')).toBe('powder');
    expect(strikes('scribe')).toBeUndefined();
  });
});

describe('what a hoof raises', () => {
  /** How many puffs and flecks a hundred hard kicks raise. */
  const raised = (snow: number, wet: number, earth: number) => {
    const effects = new Effects(new Fog(16, 0), new THREE.Texture());
    effects.time(1000);
    effects.setWeather({snow, wet});
    for (let i = 0; i < 100; i++) effects.kick(5, 0, 5, 0, 1, earth);
    effects.time(1001);
    const [dust, flecks] = effects.group.children.map(
      mesh =>
        ((mesh as THREE.Mesh).geometry as THREE.InstancedBufferGeometry)
          .instanceCount,
    );
    return {dust, flecks};
  };

  it('is dust off dry earth', () => {
    expect(raised(0, 0, 1)).toEqual({dust: 100, flecks: 0});
  });
  it('is mud, not dust, where the earth is wet', () => {
    const {dust, flecks} = raised(0, 1, 1);
    expect(dust).toBe(0);
    expect(flecks).toBeGreaterThan(100);
  });
  it('is snow where it lies, wet or not', () => {
    const {dust, flecks} = raised(1, 1, 0);
    expect(dust).toBe(100);
    expect(flecks).toBeGreaterThan(100);
  });
});

describe('the footfalls that raise it', () => {
  const footing = {
    phase: 0,
    cycle: 1,
    heading: Math.PI / 2,
    feet: [
      {lands: 0, ahead: 0, left: 0.02},
      {lands: 0.5, ahead: 0, left: -0.02},
    ],
    hoof: false,
  };
  /** One walking two tiles east over `map`, two cycles of its gait. */
  const walk = (map: ReturnType<typeof blankMap>, own = true) => {
    const kick = vi.fn<KickFn>();
    const fog = new Fog(map.size, 0);
    if (!own) vi.spyOn(fog, 'canSee').mockReturnValue(false);
    const prints = new Footprints(map, fog);
    for (const n of [0, 1]) {
      prints.begin(1000 + n * 16);
      const phase = 0.1 + n * 2;
      prints.walk(1, 20 + n * 2, 20.5, own, {...footing, phase}, kick);
      prints.end();
    }
    return {kick, prints: prints.mesh.count};
  };

  it('are heard on a dry trail, which takes no print', () => {
    const map = blankMap(48);
    for (let x = 0; x < map.size; x++) {
      map.pathLevel[20 * map.size + x] = PathLevel.trail;
    }
    const {kick, prints} = walk(map);
    expect(prints).toBe(0);
    expect(kick).toHaveBeenCalledTimes(4);
    for (const [, , , , earth] of kick.mock.calls) expect(earth).toBe(1);
  });

  it('are not heard on water, nor out of the viewer’s sight', () => {
    const wet = blankMap(48);
    wet.terrain.fill(Terrain.water);
    expect(walk(wet).kick).not.toHaveBeenCalled();
    expect(walk(blankMap(48), false).kick).not.toHaveBeenCalled();
  });
});
