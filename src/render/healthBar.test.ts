import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {BuildingBars, healthBand, healthFill} from './healthBar.ts';

describe('the fill of a health bar', () => {
  it('is none at full health, and what is left once hurt', () => {
    expect(healthFill(750, 750)).toBeNull();
    expect(healthFill(560, 750)).toBeCloseTo(0.7467, 3);
    expect(healthFill(300, 750)).toBeCloseTo(0.4, 6);
    expect(healthFill(75, 750)).toBeCloseTo(0.1, 6);
  });

  it('is none for what has no hit points to lose', () => {
    expect(healthFill(0, 0)).toBeNull();
  });

  it('never runs past either end', () => {
    expect(healthFill(900, 750)).toBeNull();
    expect(healthFill(-5, 750)).toBe(0);
  });

  it('goes green, then amber, then red as health falls', () => {
    expect(healthBand(0.75)).toBe('plenty');
    expect(healthBand(0.4)).toBe('half');
    expect(healthBand(0.1)).toBe('little');
  });
});

describe('the bars over the buildings', () => {
  const draw = (
    snaps: {hp: number; maxHp: number; seen: boolean}[],
  ): number => {
    const bars = new BuildingBars();
    const at = new THREE.Vector3(10, 0, 10);
    bars.begin();
    for (const s of snaps) bars.add(s, s.seen, at, 3);
    bars.end();
    // A bar is a back and a fill.
    return bars.count / 2;
  };

  it('draws one for each hurt building in sight and none at full health', () => {
    expect(
      draw([
        {hp: 560, maxHp: 750, seen: true},
        {hp: 300, maxHp: 750, seen: true},
        {hp: 750, maxHp: 750, seen: true},
      ]),
    ).toBe(2);
  });

  it('draws none for a hurt building the viewer cannot see now', () => {
    expect(draw([{hp: 100, maxHp: 750, seen: false}])).toBe(0);
  });

  it('is as wide as the footprint and filled to what is left', () => {
    const bars = new BuildingBars();
    bars.begin();
    bars.add({hp: 300, maxHp: 750}, true, new THREE.Vector3(10, 0, 10), 3);
    bars.end();
    const mesh = bars.object.children[0] as THREE.InstancedMesh;
    const m = new THREE.Matrix4();
    const scale = new THREE.Vector3();
    mesh.getMatrixAt(0, m);
    m.decompose(new THREE.Vector3(), new THREE.Quaternion(), scale);
    expect(scale.x).toBeCloseTo(3, 6);
    mesh.getMatrixAt(1, m);
    m.decompose(new THREE.Vector3(), new THREE.Quaternion(), scale);
    expect(scale.x).toBeCloseTo(1.2, 6);
  });
});
