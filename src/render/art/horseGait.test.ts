/** Hooves that stay where they are put. */
import * as fs from 'node:fs';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {beforeAll, describe, expect, it} from 'vitest';
import {SADDLE_HEIGHT} from '../../../tools/art/lib/tack.ts';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import {HORSE_GAITS, horseGaits, type HorseGaitName} from './horseGait.ts';

// The loader reports progress on reading the model's embedded data.
globalThis.ProgressEvent ??=
  class extends Event {} as unknown as typeof ProgressEvent;

const FILE = new URL('../../../synty/animals/Horse.gltf', import.meta.url);

interface Loaded {
  root: THREE.Group;
  clips: THREE.AnimationClip[];
}

async function horse(): Promise<Loaded> {
  const gltf = await new GLTFLoader().parseAsync(
    fs.readFileSync(FILE, 'utf8'),
    '',
  );
  const root = new THREE.Group();
  root.add(gltf.scene);
  return {root, clips: gltf.animations};
}

const skinned = (root: THREE.Object3D): THREE.SkinnedMesh[] => {
  const out: THREE.SkinnedMesh[] = [];
  root.traverse(o => {
    if (o instanceof THREE.SkinnedMesh) out.push(o);
  });
  return out;
};

const at = (mesh: THREE.SkinnedMesh, i: number): THREE.Vector3 => {
  const p = new THREE.Vector3().fromBufferAttribute(
    mesh.geometry.getAttribute('position'),
    i,
  );
  mesh.applyBoneTransform(i, p);
  return p.applyMatrix4(mesh.matrixWorld);
};

/** Stands the horse as the game does: the pack's first idle frame, sized so
 * its back is where the saddle sits (tools/art/lib/horse.ts). */
function stand({root, clips}: Loaded): void {
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(THREE.AnimationClip.findByName(clips, 'Idle')!).play();
  mixer.setTime(0);
  root.updateMatrixWorld(true);
  const meshes = skinned(root);
  for (const m of meshes) m.skeleton.update();
  let ground = Infinity;
  for (const m of meshes) {
    const n = m.geometry.getAttribute('position').count;
    for (let i = 0; i < n; i++) ground = Math.min(ground, at(m, i).y);
  }
  const hit = new THREE.Raycaster(
    new THREE.Vector3(0, 20, 0),
    new THREE.Vector3(0, -1, 0),
  ).intersectObjects(meshes, false)[0]!;
  const model = root.children[0]!;
  model.scale.setScalar((SADDLE_HEIGHT - 0.07) / (hit.point.y - ground));
  model.position.y = -ground * model.scale.x;
  // Left posed: stopping the clip would put the bones back as they were
  // bound, not as the horse stands.
  root.updateMatrixWorld(true);
}

describe('a horse’s hooves', () => {
  let loaded: Loaded;
  beforeAll(async () => {
    loaded = await horse();
    stand(loaded);
  });

  it.each(Object.keys(HORSE_GAITS) as HorseGaitName[])(
    'stay put in the %s, and the legs reach them',
    name => {
      const {root, clips} = loaded;
      // Made first: it leaves the horse standing, to measure.
      const gait = horseGaits(root, clips).find(g => g.name === name)!;
      const meshes = skinned(root);
      for (const m of meshes) m.skeleton.update();
      // The soles, as it stands: the lowest points skinned to each hoof.
      const legs = ['FrontLegL', 'FrontLegR', 'BackLegL', 'BackLegR'];
      const soles = legs.map(leg => {
        const hoof = `IK${leg}`;
        const toe = `${leg.startsWith('Front') ? 'FF' : 'FFB'}${leg.slice(-1)}`;
        const points: [THREE.SkinnedMesh, number, number][] = [];
        for (const m of meshes) {
          const bones = m.skeleton.bones.map(b => b.name);
          const index = m.geometry.getAttribute('skinIndex');
          const weight = m.geometry.getAttribute('skinWeight');
          for (let i = 0; i < index.count; i++) {
            let w = 0;
            for (let k = 0; k < 4; k++) {
              const bone = bones[index.getComponent(i, k)]!;
              if (bone === hoof || bone === toe) {
                w += weight.getComponent(i, k);
              }
            }
            if (w > 0.99) points.push([m, i, at(m, i).y]);
          }
        }
        return points
          .sort((a, b) => a[2] - b[2])
          .slice(0, 8)
          .map(([m, i]) => [m, i] as const);
      });
      const ground = Math.min(...soles.flat().map(([m, i]) => at(m, i).y));
      const stride = HORSE_GAITS[name].stride * METRES_PER_TILE;
      const frames = 120;
      // Where each sole is, a cycle on, at each frame it is down.
      const marks = soles.map(() => [] as (number | null)[]);
      for (let f = 0; f < frames; f++) {
        const t = f / frames;
        gait.pose(t);
        root.updateMatrixWorld(true);
        for (const m of meshes) m.skeleton.update();
        for (const [l, sole] of soles.entries()) {
          const points = sole.map(([m, i]) => at(m, i));
          const low = Math.min(...points.map(p => p.y));
          // Nothing goes into the ground.
          expect(low).toBeGreaterThan(ground - 0.01);
          const z = points.reduce((s, p) => s + p.z, 0) / points.length;
          marks[l]![f] = low < ground + 0.012 ? z + stride * t : null;
        }
        // Each leg meets its hoof.
        for (const leg of legs) {
          const front = leg.startsWith('Front');
          const side = leg.slice(-1);
          const lower = root.getObjectByName(
            front ? `FrontLowerLeg${side}` : `BackLowerLeg${side}`,
          )!;
          const hoof = root.getObjectByName(`IK${leg}`)!;
          const knee = lower.getWorldPosition(new THREE.Vector3());
          // The cannon keeps its length.
          expect(
            Math.abs(
              knee.distanceTo(hoof.getWorldPosition(new THREE.Vector3())) -
                lengths.get(leg)!,
            ),
          ).toBeLessThan(0.003);
        }
      }
      for (const [l, at] of marks.entries()) {
        const down = at.filter(w => w !== null).length / frames;
        // Down for as long as the gait has it down.
        const duty = HORSE_GAITS[name].duty!;
        expect(down).toBeGreaterThan(
          (legs[l]!.startsWith('Front') ? duty.front : duty.back) - 0.04,
        );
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
        // Within a couple of centimetres.
        for (const spread of spreads) expect(spread).toBeLessThan(0.02);
      }
    },
  );
});

/** Each leg's cannon, knee to hoof, as the horse stands. */
const lengths = new Map<string, number>();
beforeAll(async () => {
  const fresh = await horse();
  stand(fresh);
  for (const leg of ['FrontLegL', 'FrontLegR', 'BackLegL', 'BackLegR']) {
    const side = leg.slice(-1);
    const lower = fresh.root.getObjectByName(
      leg.startsWith('Front') ? `FrontLowerLeg${side}` : `BackLowerLeg${side}`,
    )!;
    const hoof = fresh.root.getObjectByName(`IK${leg}`)!;
    lengths.set(
      leg,
      lower
        .getWorldPosition(new THREE.Vector3())
        .distanceTo(hoof.getWorldPosition(new THREE.Vector3())),
    );
  }
});
