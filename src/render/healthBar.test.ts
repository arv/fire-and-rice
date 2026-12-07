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

  it('faces the camera whichever way it looks, centred where it was', () => {
    for (const heading of [0, 90, 135, 180].map(d => (d * Math.PI) / 180)) {
      const bars = new BuildingBars();
      bars.heading = heading;
      bars.begin();
      bars.add({hp: 300, maxHp: 750}, true, new THREE.Vector3(10, 2, 10), 3);
      bars.end();
      const mesh = bars.object.children[0] as THREE.InstancedMesh;
      const m = new THREE.Matrix4();
      mesh.getMatrixAt(0, m);
      // The square's face before its lean back (barGeometry), as placed:
      // toward the camera, which stands behind what it looks at (south of
      // it, looking north).
      const normal = new THREE.Vector3(0, 0, 1)
        .applyMatrix3(new THREE.Matrix3().getNormalMatrix(m))
        .normalize();
      const level = Math.hypot(normal.x, normal.z);
      expect(normal.x / level).toBeCloseTo(-Math.sin(heading), 6);
      expect(normal.z / level).toBeCloseTo(Math.cos(heading), 6);
      // Its left end and its right, across the screen about the middle.
      const left = new THREE.Vector3(0, 0, 0).applyMatrix4(m);
      const right = new THREE.Vector3(1, 0, 0).applyMatrix4(m);
      expect((left.x + right.x) / 2).toBeCloseTo(10, 6);
      expect((left.z + right.z) / 2).toBeCloseTo(10, 6);
      expect(right.x - left.x).toBeCloseTo(3 * Math.cos(heading), 6);
      expect(right.z - left.z).toBeCloseTo(3 * Math.sin(heading), 6);
    }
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
