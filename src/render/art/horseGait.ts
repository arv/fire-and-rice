/**
 * The horse's walk, trot and gallop, with hooves that stay where they are
 * put. The animal pack's horse has a walk and a gallop but no trot, and
 * neither keeps its hooves still at any one pace: in the walk the fore
 * hooves go back half as far as the hind ones in a step.
 *
 * Each gait here is made from one of the pack's clips. Every leg plays that
 * clip on a clock of its own, stretched so that the leg's time on the
 * ground and in the air fall where the gait wants them; the hoof is then
 * put where the gait says, flat on the ground going back at the pace while
 * it is down and on the clip's own arc forward while it is up, and the leg
 * is bent to reach it. The body, neck and tail play the clip as it is.
 *
 * The hoof and pastern are skinned to the pack's IK control bones, which
 * hang from the armature, not from the leg, so a hoof is placed by moving
 * that bone, and the leg (two bones of it) is bent to meet it.
 */
import * as THREE from 'three';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import type {PosedClip} from '../walker/bakeBones.ts';

export type HorseGaitName = 'Walk' | 'Trot' | 'Gallop';

/** The legs, by the pack's bone names. */
const LEGS = ['FrontL', 'FrontR', 'BackL', 'BackR'] as const;
type Leg = (typeof LEGS)[number];

interface LegBones {
  /** Every bone of the leg, which plays on the leg's own clock. */
  all: string[];
  /** The two bent to reach the hoof. */
  upper: string;
  lower: string;
  /** The pastern and hoof: the pack's IK control. */
  hoof: string;
  /** The toe, which tips the hoof as it leaves the ground. */
  toe: string;
}

function legBones(leg: Leg): LegBones {
  const side = leg.endsWith('L') ? 'L' : 'R';
  if (leg.startsWith('Front')) {
    return {
      all: [
        `FrontShoulder${side}`,
        `FrontUpperLeg${side}`,
        `FrontLowerLeg${side}`,
        `IKFrontLeg${side}`,
        `FF${side}`,
      ],
      upper: `FrontUpperLeg${side}`,
      lower: `FrontLowerLeg${side}`,
      hoof: `IKFrontLeg${side}`,
      toe: `FF${side}`,
    };
  }
  return {
    all: [
      `BackShoulder${side}`,
      `BackLeg${side}`,
      `BackUpperLeg${side}`,
      `BackLowerLeg${side}`,
      `IKBackLeg${side}`,
      `FFB${side}`,
    ],
    upper: `BackUpperLeg${side}`,
    lower: `BackLowerLeg${side}`,
    hoof: `IKBackLeg${side}`,
    toe: `FFB${side}`,
  };
}

export interface HorseGait {
  /** The pack's clip it is made from. */
  from: 'Walk' | 'Gallop';
  /** Tiles the horse goes in one cycle. */
  stride: number;
  /** When each hoof comes down, in cycles: the clip's own if left out. */
  lands?: Record<Leg, number>;
  /** The share of a cycle each hoof is down, fore and hind: the clip's own
   * if left out. */
  duty?: {front: number; back: number};
  /** How much lower the body goes, in metres, than the clip has it: the
   * pack's horse stands on straight fore legs, which reach no farther. */
  crouch?: number;
  /** How far the body drops, in metres, as each pair of hooves takes the
   * weight: twice a cycle. */
  bounce?: number;
}

export const HORSE_GAITS: Record<HorseGaitName, HorseGait> = {
  // The pack's walk, its four beats evenly spaced, hind then fore on each
  // side.
  Walk: {
    from: 'Walk',
    stride: 0.3,
    lands: {BackL: 0, FrontL: 0.25, BackR: 0.5, FrontR: 0.75},
    duty: {front: 0.5, back: 0.62},
    crouch: 0.07,
  },
  // Diagonal pairs together, with a moment in the air between them: the
  // quick trot of a small horse under a load. Made from the walk, whose
  // legs lift low.
  Trot: {
    from: 'Walk',
    stride: 0.64,
    lands: {BackL: 0, FrontR: 0, BackR: 0.5, FrontL: 0.5},
    duty: {front: 0.28, back: 0.32},
    crouch: 0.07,
    bounce: 0.03,
  },
  // The pack's gallop as it is timed, at a stride that suits a samurai's
  // horse's speed. The fore hooves are down only a moment: they reach no
  // farther.
  Gallop: {
    from: 'Gallop',
    stride: 0.9,
    duty: {front: 0.09, back: 0.18},
    crouch: 0.06,
  },
};

/** Tiles a cycle of each gait covers. */
export function horseStride(name: HorseGaitName): number {
  return HORSE_GAITS[name].stride;
}

/** One clip's tracks, each bound to its bone, to be set at any time. */
interface Sampler {
  set(time: number, only?: ReadonlySet<string>): void;
  duration: number;
}

function sampler(root: THREE.Object3D, clip: THREE.AnimationClip): Sampler {
  const tracks = clip.tracks.flatMap(track => {
    const {nodeName, propertyName} = THREE.PropertyBinding.parseTrackName(
      track.name,
    );
    const node = root.getObjectByName(nodeName);
    if (!node) return [];
    if (
      propertyName !== 'position' &&
      propertyName !== 'quaternion' &&
      propertyName !== 'scale'
    ) {
      return [];
    }
    // Untyped, but every track has one: the interpolation it was made with.
    const interpolant = (
      track as unknown as {createInterpolant(): THREE.Interpolant}
    ).createInterpolant();
    const target = node[propertyName];
    return [{name: nodeName, interpolant, target}];
  });
  return {
    duration: clip.duration,
    set(time, only) {
      for (const {name, interpolant, target} of tracks) {
        if (only && !only.has(name)) continue;
        const v = interpolant.evaluate(time) as Float32Array;
        target.fromArray(v);
      }
    },
  };
}

/** When a leg's hoof is down in a clip: from `on` for `duty`, in cycles. */
interface Down {
  on: number;
  duty: number;
}

/** The longest run of the cycle the hoof spends low, sampled. */
function downIn(
  sample: Sampler,
  hoof: THREE.Object3D,
  only: ReadonlySet<string>,
): Down {
  const n = 240;
  const heights: number[] = [];
  for (let i = 0; i < n; i++) {
    sample.set((i / n) * sample.duration, only);
    heights.push(hoof.position.y);
  }
  const low = Math.min(...heights);
  const high = Math.max(...heights);
  // A hoof down rocks a little on the ground: the pack's horse stands about
  // 4 units tall, and this is a centimetre or two.
  const down = heights.map(y => y < low + 0.04 + 0.03 * (high - low));
  // Start the search from a moment it is up.
  const from = down.indexOf(false);
  let best = {on: 0, length: 0};
  let run = -1;
  for (let k = 1; k <= n; k++) {
    const i = (from + k) % n;
    if (down[i] && run < 0) run = i;
    if (!down[i] && run >= 0) {
      const length = (i - run + n) % n;
      if (length > best.length) best = {on: run, length};
      run = -1;
    }
  }
  return {on: best.on / n, duty: best.length / n};
}

const wrap = (x: number): number => x - Math.floor(x);

/** Metres at least a hoof in the air is off the ground, once it is up. */
const CLEARANCE = 0.05;
/** The share of its time in the air a hoof takes to lift clear, and to come
 * down. */
const UP_DOWN = 0.06;

/** Rotates `bone` by `turn`, given in the world. */
function turnInWorld(bone: THREE.Object3D, turn: THREE.Quaternion): void {
  const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
  const local = parent.clone().invert().multiply(turn).multiply(parent);
  bone.quaternion.premultiply(local);
  bone.updateMatrixWorld(true);
}

/** Bends `upper` and `lower` so that `end` (a point fixed to `lower`) meets
 * `target`, keeping the plane the leg bends in. */
function reach(
  upper: THREE.Object3D,
  lower: THREE.Object3D,
  end: THREE.Vector3,
  target: THREE.Vector3,
): void {
  upper.updateMatrixWorld(true);
  const a = upper.getWorldPosition(new THREE.Vector3());
  const b = lower.getWorldPosition(new THREE.Vector3());
  const c = lower.localToWorld(end.clone());
  const ab = a.distanceTo(b);
  const bc = b.distanceTo(c);
  const want = THREE.MathUtils.clamp(
    a.distanceTo(target),
    Math.abs(ab - bc) + 1e-5,
    ab + bc - 1e-5,
  );
  const toA = a.clone().sub(b);
  const toC = c.clone().sub(b);
  const axis = toC.clone().cross(toA);
  if (axis.lengthSq() > 1e-12) {
    axis.normalize();
    const now = toC.angleTo(toA);
    const cos = (ab * ab + bc * bc - want * want) / (2 * ab * bc);
    const wanted = Math.acos(THREE.MathUtils.clamp(cos, -1, 1));
    turnInWorld(
      lower,
      new THREE.Quaternion().setFromAxisAngle(axis, now - wanted),
    );
  }
  const after = lower.localToWorld(end.clone());
  turnInWorld(
    upper,
    new THREE.Quaternion().setFromUnitVectors(
      after.sub(a).normalize(),
      target.clone().sub(a).normalize(),
    ),
  );
}

/** A vertex of a hoof's sole: which mesh, which vertex. */
interface SolePoint {
  mesh: THREE.SkinnedMesh;
  index: number;
}

/** The lowest vertices of a hoof as it stands: those skinned to the hoof and
 * its toe alone. */
function soleOf(
  meshes: readonly THREE.SkinnedMesh[],
  hoof: THREE.Object3D,
  toe: THREE.Object3D,
): SolePoint[] {
  const points: (SolePoint & {y: number})[] = [];
  for (const mesh of meshes) {
    const bones = mesh.skeleton.bones;
    const index = mesh.geometry.getAttribute('skinIndex');
    const weight = mesh.geometry.getAttribute('skinWeight');
    for (let i = 0; i < index.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) {
        const b = bones[index.getComponent(i, k)];
        if (b === hoof || b === toe) w += weight.getComponent(i, k);
      }
      if (w < 0.99) continue;
      points.push({mesh, index: i, y: vertexAt({mesh, index: i}).y});
    }
  }
  return points
    .sort((a, b) => a.y - b.y)
    .slice(0, 12)
    .map(({mesh, index}) => ({mesh, index}));
}

const point = new THREE.Vector3();
function vertexAt({mesh, index}: SolePoint): THREE.Vector3 {
  point.fromBufferAttribute(mesh.geometry.getAttribute('position'), index);
  mesh.applyBoneTransform(index, point);
  return point.applyMatrix4(mesh.matrixWorld);
}

/** The lowest of these points, in the world, as the bones are now (their
 * matrices up to date). */
function lowest(sole: readonly SolePoint[]): number {
  const skeletons = new Set(sole.map(p => p.mesh.skeleton));
  for (const s of skeletons) s.update();
  let low = Infinity;
  for (const p of sole) low = Math.min(low, vertexAt(p).y);
  return low;
}

/**
 * The horse's gaits as clips posed by hand, over the armature under `root`,
 * from the pack's `clips`. Leaves the horse standing (the pack's Idle):
 * where the hooves meet the legs is measured so.
 */
export function horseGaits(
  root: THREE.Object3D,
  clips: readonly THREE.AnimationClip[],
  fps = 48,
): PosedClip[] {
  // Measured as it stands.
  const standing = THREE.AnimationClip.findByName(
    clips as THREE.AnimationClip[],
    'Idle',
  );
  const stand = (): void => {
    if (standing) sampler(root, standing).set(0);
    root.updateMatrixWorld(true);
  };
  stand();
  const armature = root.getObjectByName('AnimalArmature')!;
  // Model units to a tile.
  const metres = armature.getWorldScale(new THREE.Vector3()).x;
  const perTile = METRES_PER_TILE / metres;
  const bone = (name: string): THREE.Object3D => {
    const found = root.getObjectByName(name);
    if (!found) throw new Error(`the horse has no bone called ${name}`);
    return found;
  };
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse(o => {
    if (o instanceof THREE.SkinnedMesh) meshes.push(o);
  });
  for (const m of meshes) m.skeleton.update();
  const legs = LEGS.map(leg => {
    const names = legBones(leg);
    const upper = bone(names.upper);
    const lower = bone(names.lower);
    const hoof = bone(names.hoof);
    const toe = bone(names.toe);
    return {
      sole: soleOf(meshes, hoof, toe),
      leg,
      only: new Set(names.all),
      upper,
      lower,
      hoof,
      // Where the hoof's bone meets the leg, on the leg, as it stands.
      end: lower.worldToLocal(hoof.getWorldPosition(new THREE.Vector3())),
      // How the hoof stands, flat on the ground, which it keeps while down.
      flat: {
        y: hoof.position.y,
        hoof: hoof.quaternion.clone(),
        toe: toe.quaternion.clone(),
      },
      toe,
    };
  });
  const ground = Math.min(...legs.map(l => lowest(l.sole)));
  const body = bone('Body');
  const keep = (o: THREE.Object3D) => ({
    position: o.position.clone(),
    quaternion: o.quaternion.clone(),
  });

  const made = (Object.keys(HORSE_GAITS) as HorseGaitName[]).map(name => {
    const gait = HORSE_GAITS[name];
    const clip = THREE.AnimationClip.findByName(
      clips as THREE.AnimationClip[],
      gait.from,
    );
    if (!clip) throw new Error(`the horse has no clip called ${gait.from}`);
    const sample = sampler(root, clip);
    const stride = gait.stride * perTile;
    const plan = legs.map(l => {
      const own = downIn(sample, l.hoof, l.only);
      const on = gait.lands?.[l.leg] ?? own.on;
      const duty = gait.duty
        ? gait.duty[l.leg.startsWith('Front') ? 'front' : 'back']
        : own.duty;
      // Where the clip has the hoof as it lands and as it lifts, which the
      // swing between is measured against.
      const at = (t: number) => {
        sample.set(wrap(t) * sample.duration, l.only);
        return l.hoof.position.clone();
      };
      const landing = at(own.on);
      const lifting = at(own.on + own.duty);
      return {...l, on, duty, own, landing, lifting};
    });
    const legBound = new Set(legs.flatMap(l => [...l.only]));
    const notLegs = new Set(
      clip.tracks
        .map(t => THREE.PropertyBinding.parseTrackName(t.name).nodeName)
        .filter(n => !legBound.has(n)),
    );
    return {
      name,
      duration: 1,
      fps,
      pose: (t: number) => {
        // Each leg on its own clock, kept aside while the body plays.
        const posed = plan.map(p => {
          const q = wrap(t - p.on);
          const down = q < p.duty;
          // The clip's moment for this leg: down maps to down, up to up.
          const u = down ? q / p.duty : (q - p.duty) / (1 - p.duty);
          const clipT = down
            ? p.own.on + u * p.own.duty
            : p.own.on + p.own.duty + u * (1 - p.own.duty);
          sample.set(wrap(clipT) * sample.duration, p.only);
          const bones = [...p.only].map(n => {
            const o = bone(n);
            return {o, ...keep(o)};
          });
          // Where the hoof goes. Down, it is still on the ground while the
          // horse goes on: back the length the horse goes, centred where the
          // clip puts it. Up, it follows the clip's own arc forward from
          // where it lifted to where it will land.
          const middle = (p.landing.z + p.lifting.z) / 2;
          const sweep = stride * p.duty;
          const front = middle + sweep / 2;
          const back = middle - sweep / 2;
          const hoof = p.hoof.position.clone();
          // How far the hoof's lowest point is to be off the ground.
          let clear = 0;
          if (down) {
            hoof.z = front - sweep * u;
            hoof.y = p.flat.y;
            for (const b of bones) {
              if (b.o === p.hoof) b.quaternion.copy(p.flat.hoof);
              if (b.o === p.toe) b.quaternion.copy(p.flat.toe);
            }
          } else {
            const span = p.landing.z - p.lifting.z;
            const along =
              Math.abs(span) > 1e-6 ? (hoof.z - p.lifting.z) / span : u;
            // Measured from where the clip has it down, put on the ground,
            // and clear of it from soon after it lifts until just before it
            // lands, so that it never drags.
            const ground = THREE.MathUtils.lerp(p.lifting.y, p.landing.y, u);
            clear = CLEARANCE * Math.min(1, u / UP_DOWN, (1 - u) / UP_DOWN);
            hoof.y = p.flat.y + Math.max(clear / metres, hoof.y - ground);
            // Straight up off the ground as it lifts, and straight down onto
            // it: going back with the ground, as it was while down.
            const z = back + (front - back) * along;
            const lifted = Math.min(1, u / UP_DOWN);
            const landed = Math.min(1, (1 - u) / UP_DOWN);
            const lifting = back - stride * (q - p.duty);
            const landing = front + stride * (1 - q);
            hoof.z = THREE.MathUtils.lerp(
              landing,
              THREE.MathUtils.lerp(lifting, z, lifted),
              landed,
            );
            // And tipped as the clip has it only once it is up.
            const tipped = Math.min(lifted, landed);
            for (const b of bones) {
              if (b.o === p.hoof)
                b.quaternion.slerpQuaternions(
                  p.flat.hoof,
                  b.quaternion,
                  tipped,
                );
              if (b.o === p.toe)
                b.quaternion.slerpQuaternions(p.flat.toe, b.quaternion, tipped);
            }
          }
          return {p, bones, hoof, clear};
        });
        sample.set(t * sample.duration, notLegs);
        body.position.y -= (gait.crouch ?? 0) / metres;
        if (gait.bounce) {
          // Lowest as each pair is half way through its time down.
          const half = (gait.duty?.back ?? 0) / 2;
          const drop =
            (gait.bounce / metres) *
            (0.5 + 0.5 * Math.cos(4 * Math.PI * (t - half)));
          body.position.y -= drop;
        }
        for (const {bones} of posed) {
          for (const {o, position, quaternion} of bones) {
            o.position.copy(position);
            o.quaternion.copy(quaternion);
          }
        }
        root.updateMatrixWorld(true);
        for (const {p, hoof, clear} of posed) {
          p.hoof.position.copy(hoof);
          p.hoof.updateMatrixWorld(true);
          reach(
            p.upper,
            p.lower,
            p.end,
            p.hoof.getWorldPosition(new THREE.Vector3()),
          );
          // A hoof tipped as it lifts is kept off the ground.
          const under = ground + clear - lowest(p.sole);
          if (under > 0) {
            p.hoof.position.y += under / metres;
            p.hoof.updateMatrixWorld(true);
            reach(
              p.upper,
              p.lower,
              p.end,
              p.hoof.getWorldPosition(new THREE.Vector3()),
            );
          }
        }
      },
    };
  });
  stand();
  return made;
}
