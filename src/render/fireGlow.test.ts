import type * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {hearthSide, hearthWarmth} from './art/seasonShader.ts';
import {FireGlow} from './fireGlow.ts';
import {flicker} from './fireLevels.ts';
import type {Fog} from './fog.ts';

const SIDE = 8;
const fog = {uniforms: {uFogSize: {value: SIDE}}} as unknown as Fog;
const door = {x: 4, z: 6};
const hearth = {x: 4, z: 4};

/** Frames of `ms` each, the fire lit or not; the pools drawn after. */
function run(glow: FireGlow, frames: number, lit: boolean, at = 0): number {
  for (let i = 1; i <= frames; i++) {
    glow.begin(at + i * 50, null);
    glow.fire(1, door, hearth, 0, lit);
    glow.end();
  }
  return glow.mesh.count;
}

describe('fire glow', () => {
  it('a workshop that stands idle has no fire', () => {
    const glow = new FireGlow(fog);
    expect(run(glow, 10, false)).toBe(0);
    expect(glow.mesh.visible).toBe(false);
  });

  it('lights a pool at the door and one at the hearth while it works', () => {
    const glow = new FireGlow(fog);
    expect(run(glow, 40, true)).toBe(2);
  });

  it('dies down slowly once the work stops, and then goes', () => {
    const glow = new FireGlow(fog);
    run(glow, 80, true);
    expect(run(glow, 10, false, 4000)).toBe(2);
    expect(run(glow, 400, false, 5000)).toBe(0);
  });

  it('forgets a fire nobody asks after: out of sight, or gone', () => {
    const glow = new FireGlow(fog);
    run(glow, 40, true);
    glow.begin(5000, null);
    glow.end();
    expect(glow.mesh.count).toBe(0);
    // Back in sight but idle: nothing is left burning.
    expect(run(glow, 1, false, 6000)).toBe(0);
  });

  it('warms the roof over a hearth, and lets it cool slowly', () => {
    const glow = new FireGlow(fog);
    const warmth = (): number => {
      const texture = hearthWarmth.value as THREE.DataTexture;
      return (texture.image.data as Uint8Array)[hearth.z * SIDE + hearth.x]!;
    };
    expect(hearthSide.value).toBe(SIDE);
    // Lit when first seen, it has burned a while already.
    run(glow, 1, true);
    expect(warmth()).toBe(255);
    // Banked, the snow comes back over a minute or so, not at once.
    run(glow, 200, false, 1000);
    expect(warmth()).toBeGreaterThan(0);
    expect(warmth()).toBeLessThan(255);
    run(glow, 1400, false, 20000);
    expect(warmth()).toBe(0);
    glow.dispose();
    expect(hearthSide.value).toBe(1);
  });

  it('flickers gently, each fire on its own', () => {
    for (let t = 0; t < 30; t += 0.37) {
      const f = flicker(t, 7);
      expect(f).toBeGreaterThanOrEqual(0.7);
      expect(f).toBeLessThanOrEqual(1);
    }
    expect(flicker(3, 7)).not.toBe(flicker(3, 8));
  });
});
