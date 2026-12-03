/** Hooves that stay where they are put. */
import * as THREE from 'three';
import {beforeAll, describe, expect, it} from 'vitest';
import {bareHorse, type Horse} from '../../../tools/art/lib/horse.ts';
import {legBoneNames, LEGS, type Leg} from '../../../tools/art/lib/horseRig.ts';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import {HORSE_GAITS, poseHorse, type HorseGaitName} from './horseGait.ts';

let horse: Horse;
let mesh: THREE.SkinnedMesh;
/** For each leg, the vertices of its sole. */
let soles: Record<Leg, number[]>;

const vertex = (i: number): THREE.Vector3 => {
  const p = new THREE.Vector3().fromBufferAttribute(
    mesh.geometry.getAttribute('position'),
    i,
  );
  mesh.applyBoneTransform(i, p);
  return p.applyMatrix4(mesh.matrixWorld);
};

function pose(...[name, t]: [Parameters<typeof poseHorse>[1], number]): void {
  poseHorse(horse.skeleton, name, t);
  horse.object.updateMatrixWorld(true);
  horse.skeleton.update();
}

const sole = (leg: Leg): THREE.Vector3[] => soles[leg].map(vertex);

const lowest = (points: readonly THREE.Vector3[]): number =>
  Math.min(...points.map(p => p.y));

const middle = (points: readonly THREE.Vector3[]): number =>
  points.reduce((sum, p) => sum + p.z, 0) / points.length;

/** A cannon, knee or hock to fetlock, as the side of the horse shows it. */
function cannon(leg: Leg): number {
  const names = legBoneNames(leg);
  const at = (name: string): THREE.Vector3 =>
    horse.skeleton.bones.find(b => b.name === name)!.position;
  const [a, b] = [at(names.cannon), at(names.pastern)];
  return Math.hypot(a.y - b.y, a.z - b.z);
}

const standing = new Map<Leg, number>();

beforeAll(() => {
  horse = bareHorse();
  mesh = horse.model.getObjectByName('Horse') as THREE.SkinnedMesh;
  horse.object.updateMatrixWorld(true);
  horse.skeleton.update();
  const index = mesh.geometry.getAttribute('skinIndex');
  const weight = mesh.geometry.getAttribute('skinWeight');
  const bones = horse.skeleton.bones.map(b => b.name);
  soles = Object.fromEntries(
    LEGS.map(leg => {
      const hoof = legBoneNames(leg).hoof;
      const own: number[] = [];
      for (let i = 0; i < index.count; i++) {
        let w = 0;
        for (let k = 0; k < 4; k++) {
          if (bones[index.getComponent(i, k)] === hoof) {
            w += weight.getComponent(i, k);
          }
        }
        if (w > 0.99) own.push(i);
      }
      const ground = lowest(own.map(vertex));
      return [leg, own.filter(i => vertex(i).y < ground + 0.005)];
    }),
  ) as Record<Leg, number[]>;
  for (const leg of LEGS) standing.set(leg, cannon(leg));
});

describe('a horse’s hooves', () => {
  it('stand on the ground', () => {
    for (const leg of LEGS) {
      expect(soles[leg].length).toBeGreaterThanOrEqual(8);
      expect(Math.abs(lowest(sole(leg)))).toBeLessThan(0.005);
    }
  });

  it.each(Object.keys(HORSE_GAITS) as HorseGaitName[])(
    'stay put in the %s, and the legs reach them',
    name => {
      const gait = HORSE_GAITS[name];
      const stride = gait.stride * METRES_PER_TILE;
      const frames = 120;
      // Where each sole is, a cycle on, at each frame it is down.
      const marks = LEGS.map(() => [] as (number | null)[]);
      for (let f = 0; f < frames; f++) {
        const t = f / frames;
        pose(name, t);
        for (const [l, leg] of LEGS.entries()) {
          const points = sole(leg);
          const low = lowest(points);
          // Nothing goes into the ground.
          expect(low).toBeGreaterThan(-0.01);
          marks[l]![f] = low < 0.012 ? middle(points) + stride * t : null;
          expect(Math.abs(cannon(leg) - standing.get(leg)!)).toBeLessThan(
            0.003,
          );
        }
      }
      for (const [l, at] of marks.entries()) {
        const down = at.filter(w => w !== null).length / frames;
        // Down for as long as the gait has it down.
        const duty = LEGS[l]!.startsWith('Front')
          ? gait.duty.front
          : gait.duty.back;
        expect(down).toBeGreaterThan(duty - 0.04);
        const from = at.findIndex(w => w === null);
        let run: number[] = [];
        const spreads: number[] = [];
        for (let k = 1; k <= frames; k++) {
          const i = (from + k) % frames;
          const w = at[i];
          if (w === null || w === undefined) {
            if (run.length) spreads.push(Math.max(...run) - Math.min(...run));
            run = [];
          } else run.push(w + (from + k >= frames ? stride : 0));
        }
        expect(spreads.length).toBeGreaterThan(0);
        // Within a couple of centimetres.
        for (const spread of spreads) expect(spread).toBeLessThan(0.02);
      }
    },
  );

  it('walk in four beats and trot in two', () => {
    const beats = (name: HorseGaitName): number =>
      new Set(Object.values(HORSE_GAITS[name].lands)).size;
    expect(beats('Walk')).toBe(4);
    expect(beats('Trot')).toBe(2);
    const {lands, duty} = HORSE_GAITS.Trot;
    expect(lands.FrontL).toBe(lands.BackR);
    expect(lands.FrontR).toBe(lands.BackL);
    // A moment with nothing on the ground between the two.
    expect(Math.max(duty.front, duty.back)).toBeLessThan(0.5);
  });

  it('stay where they are while it stands about', () => {
    // The two that neither rest nor paw.
    for (const leg of ['FrontR', 'BackL'] as const) {
      const seen: number[] = [];
      for (let f = 0; f < 100; f++) {
        pose('Idle', f / 100);
        const points = sole(leg);
        expect(Math.abs(lowest(points))).toBeLessThan(0.01);
        seen.push(middle(points));
      }
      expect(Math.max(...seen) - Math.min(...seen)).toBeLessThan(0.02);
    }
  });

  it('stay behind where they are while its rider fights', () => {
    for (const leg of ['BackL', 'BackR'] as const) {
      const seen: number[] = [];
      for (let f = 0; f < 100; f++) {
        pose('Fight', f / 100);
        const points = sole(leg);
        expect(Math.abs(lowest(points))).toBeLessThan(0.01);
        seen.push(middle(points));
      }
      expect(Math.max(...seen) - Math.min(...seen)).toBeLessThan(0.02);
    }
  });
});

describe('a falling horse', () => {
  it('ends on its side, lying on the ground', () => {
    for (let f = 0; f <= 20; f++) {
      pose('Death', f / 20);
      const count = mesh.geometry.getAttribute('position').count;
      let low = Infinity;
      let high = -Infinity;
      for (let i = 0; i < count; i++) {
        const {y} = vertex(i);
        low = Math.min(low, y);
        high = Math.max(high, y);
      }
      expect(low).toBeGreaterThan(-0.12);
      expect(low).toBeLessThan(0.05);
      if (f === 20) expect(high).toBeLessThan(1.1);
    }
  });
});
