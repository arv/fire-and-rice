/**
 * Dresses the pack's plain villager. The body comes thin, in flat colours and
 * the same clothes for all. Here it gets a sturdier build on the same
 * skeleton, with bigger hands, feet and head, a coat with a skirt to it, a
 * sash, wrapped shins and sandals, and every colour is painted: darker in the
 * folds and at the feet, lighter where the light falls.
 *
 * All of it is done in the pose the body was bound in: arms straight out,
 * in metres, facing +z. Which part of the body a triangle is, the pack's
 * palette says.
 */
import * as THREE from 'three';
import {armour, type Armour} from './armour.ts';
import {
  ARM,
  hanging,
  round,
  tone,
  TRUNK_Z,
  tube,
  under,
  type BoneOf,
} from './bodyShape.ts';
import {
  mixWeights,
  settled,
  Sheet,
  stuff,
  type Point,
  type Stuff,
  type Weights,
} from './cloth.ts';
import {face, type Beard} from './face.ts';
import {head as roundHead} from './head.ts';

/** What a villager wears. Colours are 0xRRGGBB. */
export interface Outfit {
  /** A coat with sleeves to the elbow, one without any, or only one sleeve,
   * the other arm bare to the shoulder. All are in the owner's colour, unless
   * `cloth` says another. */
  coat?: 'sleeves' | 'vest' | 'oneSleeve';
  /** The coat's own colour, for one whose armour is in the owner's. */
  cloth?: number;
  /** How high over the ground the coat's hem is, in metres. */
  hem?: number;
  collar?: number;
  shirt?: number;
  trousers?: number;
  sash?: number;
  /** The cloth round the shins. */
  wraps?: number;
  skin?: number;
  hair?: number;
  beard?: Beard;
  /** A cloth over the nose and mouth. */
  mask?: number;
  /** A cape of straw over the shoulders, against the rain. */
  cape?: boolean;
  /** Straps over the shoulders, of what is borne on the back. */
  straps?: number;
  /** An apron from the sash down. */
  apron?: number;
  /** Sleeves with plates on them, from the elbow to the wrist. */
  bracers?: number;
  armour?: Armour;
  /** A cloak in the owner's colour, blown out behind a rider. */
  cloak?: boolean;
}

/** An outfit with all that everyone wears filled in. */
type Wears = Required<Omit<Outfit, 'armour'>> & Pick<Outfit, 'armour'>;

const PLAIN: Wears = {
  coat: 'sleeves',
  cloth: 0,
  hem: 0.69,
  collar: 0x2b2622,
  shirt: 0xc9ced4,
  trousers: 0x7f7a74,
  sash: 0x5f5148,
  wraps: 0xa3a4a6,
  skin: 0xd79c70,
  hair: 0x1d1613,
  beard: 'none',
  mask: 0,
  cape: false,
  straps: 0,
  apron: 0,
  bracers: 0,
  cloak: false,
};

/** How much bigger than the pack's a villager's head is, about its joint:
 * what is worn on it grows with it. */
export const HEAD = 1.1;
const HAND = 1.2;

type Part =
  | 'skin'
  | 'scalp'
  | 'brow'
  | 'eye'
  | 'coat'
  | 'collar'
  | 'white'
  | 'belt'
  | 'boot';

/** The pack's palette, by the middle of each of its patches the body reads:
 * across and down. */
const PATCHES: readonly (readonly [number, number, Part])[] = [
  [0.02, 0.81, 'skin'],
  [0.03, 0.84, 'scalp'],
  [0.05, 0.81, 'brow'],
  [0.01, 0.99, 'eye'],
  [0.49, 0.93, 'coat'],
  [0.49, 0.95, 'coat'],
  [0.49, 0.97, 'collar'],
  [0.49, 0.89, 'white'],
  // Its folds.
  [0.49, 0.91, 'white'],
  [0.01, 0.71, 'belt'],
  [0.49, 0.57, 'boot'],
];

function partAt(u: number, v: number): Part {
  let best: Part = 'skin';
  let least = Infinity;
  for (const [pu, pv, part] of PATCHES) {
    const d = Math.hypot((u - pu) * 1.5, v - pv);
    if (d < least) {
      least = d;
      best = part;
    }
  }
  return best;
}

const {clamp, lerp, smoothstep} = THREE.MathUtils;
const TAU = Math.PI * 2;

/** Where the legs run in the bound pose. */
const LEG = {x: 0.108, z: -0.02};
/** Where the trousers are gathered, just under the knee, and the place on the
 * thigh they are drawn up from. */
const GATHERED = 0.425;
const THIGH = 0.64;
const SHOULDER = 0.19;
const ELBOW = 0.529;
const WRIST = 0.8;
/** How much longer than the pack's the sleeves are. */
const SLEEVE = 1.18;
/** The waist, where the sash is tied and the coat's skirt starts. */
const WAIST = 1.03;

/** The pack's body at `p`, made sturdier in place. */
function build(p: THREE.Vector3, part: Part): void {
  const side = Math.sign(p.x);
  const x = Math.abs(p.x);
  if (p.y > 1.5) {
    // The head, about its joint, and the neck run into it.
    const k = lerp(1, HEAD, smoothstep(p.y, 1.5, 1.57));
    p.set(p.x * k, 1.569 + (p.y - 1.569) * k, -0.005 + (p.z + 0.005) * k);
    // The collar stands wide of the neck; the neck's own top stays inside
    // the head made for it (head.ts).
    if (p.y < 1.56 && part !== 'skin' && part !== 'scalp') p.x *= 1.12;
    return;
  }
  if (x > SHOULDER + 0.04 && p.y > 1.2) {
    if (x > WRIST - 0.02) {
      const k = lerp(1.12, HAND, smoothstep(x, WRIST - 0.02, WRIST + 0.05));
      p.x =
        side *
        (WRIST +
          (x - WRIST) * lerp(1, HAND, smoothstep(x, WRIST, WRIST + 0.06)));
      p.y = 1.361 + (p.y - 1.361) * k;
      p.z = -0.034 + (p.z + 0.034) * k;
      return;
    }
    // A worker's forearm, thickest under the elbow.
    const k = 1.16 + 0.22 * Math.exp(-(((x - 0.6) / 0.09) ** 2));
    p.y = ARM.y + (p.y - ARM.y) * k;
    p.z = ARM.z + (p.z - ARM.z) * k;
    return;
  }
  if (p.y > 0.95) {
    // Broad in the chest, less so at the waist.
    const k = smoothstep(p.y, 1.02, 1.3);
    p.x *= lerp(1.06, 1.12, k);
    p.z = TRUNK_Z + (p.z - TRUNK_Z) * lerp(1.1, 1.16, k);
    return;
  }
  // Trousers full at the thigh and gathered just under the knee, so that the
  // whole of the shin is seen below them.
  const cx = side * LEG.x;
  if (part === 'white') {
    if (p.y < THIGH) {
      p.y = THIGH - ((THIGH - p.y) * (THIGH - GATHERED)) / (THIGH - 0.25);
    }
    const k = lerp(0.64, 1, smoothstep(p.y, GATHERED - 0.03, 0.62));
    p.x = cx + (p.x - cx) * k;
    p.z = LEG.z + (p.z - LEG.z) * k;
    return;
  }
  p.x = cx + (p.x - cx) * lerp(1.1, 0.95, smoothstep(p.y, 0.05, 0.1));
  p.z = LEG.z + (p.z - LEG.z) * 1.06;
}

interface Corner {
  at: THREE.Vector3;
  weights: Weights;
}

/** The weights of the body's skin at a place, from the few vertices nearest
 * to it. */
function weightsNear(
  corners: readonly Corner[],
): (at: THREE.Vector3) => Weights {
  return at => {
    // The nearest five, nearest first. Asked for hundreds of places on each
    // of two dozen people, so nothing is sorted.
    const near: {c: Corner; d: number}[] = [];
    for (const c of corners) {
      const d = c.at.distanceToSquared(at);
      if (near.length === 5 && d >= near[4]!.d) continue;
      let i = near.length;
      while (i > 0 && near[i - 1]!.d > d) i--;
      near.splice(i, 0, {c, d});
      if (near.length > 5) near.pop();
    }
    return settled(
      near.flatMap(({c, d}) =>
        c.weights.map(([b, w]) => [b, w / (d + 1e-4)] as const),
      ),
    );
  };
}

/** How light a place on somebody is painted: darker low down, and under the
 * arms. */
function fallOff(at: THREE.Vector3): number {
  return lerp(0.66, 1.06, smoothstep(at.y, 0.15, 1.45));
}

export interface Dressed {
  /** The skinned meshes the body is now, the first of which was the pack's. */
  meshes: THREE.SkinnedMesh[];
}

/** Dresses a fresh copy of the pack's villager. `team` is the colour its
 * owner's cloth is shown in here; the game sets its own. */
export function dress(
  root: THREE.Object3D,
  outfit: Outfit,
  team: number,
): Dressed {
  const wears: Wears = {...PLAIN, ...outfit};
  const dyed = wears.cloth || 0xffffff;
  let body: THREE.SkinnedMesh | undefined;
  root.traverse(object => {
    if (object instanceof THREE.SkinnedMesh) body ??= object;
  });
  if (!body) throw new Error('nobody to dress');
  const {skeleton, bindMatrix} = body;
  const bone = (name: string): number => {
    const at = skeleton.bones.findIndex(b => b.name === name);
    if (at < 0) throw new Error(`no bone called ${name}`);
    return at;
  };
  const only = (name: string): Weights => [[bone(name), 1]];
  const source = body.geometry;
  const position = source.getAttribute('position');
  const uv = source.getAttribute('uv');
  const skinIndex = source.getAttribute('skinIndex');
  const skinWeight = source.getAttribute('skinWeight');
  const corners: Corner[] = Array.from({length: position.count}, (_, i) => ({
    at: new THREE.Vector3()
      .fromBufferAttribute(position, i)
      .applyMatrix4(bindMatrix),
    weights: settled(
      [0, 1, 2, 3].map(
        k =>
          [
            skinIndex.getComponent(i, k),
            skinWeight.getComponent(i, k),
          ] as const,
      ),
    ),
  }));
  const near = weightsNear(corners);

  const sheets = {
    skin: new Sheet(),
    cloth: new Sheet(),
    team: new Sheet(),
    /** Lacquered plates in the owner's colour. */
    plates: new Sheet(),
    straw: new Sheet(),
  };

  /** What the coat is cut from. */
  const coat = wears.cloth ? sheets.cloth : sheets.team;

  const bare = (side: number): boolean =>
    wears.coat === 'vest' || (wears.coat === 'oneSleeve' && side < 0);

  // The head is made here (head.ts): the pack's own goes, down to where its
  // neck starts to bend.
  const headBone = bone('head');
  const ofHead = (j: number): boolean => {
    const [first] = corners[j]!.weights;
    return first![0] === headBone && first![1] > 0.99;
  };
  const head = roundHead(sheets.skin, only('head'), (at, hair) =>
    skinColour(at, wears, hair),
  );
  face(sheets.skin, head, wears, only('head'), at => skinColour(at, wears, 0));

  // The body itself.
  const trunk: THREE.Vector3[][] = [];
  const index = source.index!;
  for (let i = 0; i < index.count; i += 3) {
    const ids = [0, 1, 2].map(k => index.getX(i + k));
    const mid = (get: (j: number) => number): number =>
      (get(ids[0]!) + get(ids[1]!) + get(ids[2]!)) / 3;
    const part = partAt(
      mid(j => uv.getX(j)),
      mid(j => uv.getY(j)),
    );
    const x = mid(j => corners[j]!.at.x);
    const y = mid(j => corners[j]!.at.y);
    // The pack's brows and eyes are bars, and read as dark glasses.
    if (part === 'belt' || part === 'brow' || part === 'eye') continue;
    if ((part === 'skin' || part === 'scalp') && ids.every(ofHead)) continue;
    const onArm = Math.abs(x) > SHOULDER && y > 1.2;
    const isCoat =
      part === 'coat' || part === 'collar' || (part === 'white' && y > 1);
    // A bare arm is made below; a shirt's cuff is inside the sleeve.
    if (onArm && isCoat && (bare(Math.sign(x)) || part === 'white')) continue;
    const points = ids.map((j): Point => {
      const at = corners[j]!.at.clone();
      const {weights} = corners[j]!;
      if (isCoat && onArm) {
        const lining = part === 'collar';
        // Wide sleeves, longer than the pack's.
        const t = clamp((Math.abs(at.x) - SHOULDER) / 0.27, 0, 1);
        // Wide, and hanging, but for one who wears plates below them.
        const tied = wears.bracers !== 0;
        const wide = lerp(1.18, tied ? 1.14 : 1.5, t);
        const hang = at.y < ARM.y && !tied ? 1 + 0.25 * t : 1;
        const longer = SHOULDER + (Math.abs(at.x) - SHOULDER) * SLEEVE;
        at.set(
          Math.sign(at.x) *
            (Math.abs(at.x) > SHOULDER ? longer : Math.abs(at.x)),
          ARM.y + (at.y - ARM.y) * wide * hang,
          ARM.z + (at.z - ARM.z) * wide,
        );
        const dark = at.y < ARM.y ? 0.8 : 1.08;
        return {
          at,
          weights: longer > 0.42 ? near(at) : weights,
          // The cuff is turned back on its lining.
          colour: tone(lining ? wears.shirt : dyed, dark * lerp(1, 0.86, t)),
        };
      }
      build(at, part);
      // Drawn up, the trousers bend where the knee is.
      const leg =
        part === 'white' && at.y < THIGH
          ? mixWeights(
              only(x > 0 ? 'calf_l' : 'calf_r'),
              only(x > 0 ? 'thigh_l' : 'thigh_r'),
              smoothstep(at.y, 0.39, 0.5),
            )
          : weights;
      let colour: THREE.Color;
      switch (part) {
        case 'skin':
        case 'scalp':
          colour = skinColour(
            at,
            wears,
            // Cropped hair runs down the nape.
            part === 'scalp' ? under(at.z, 0.03, -0.02) : 0,
          );
          break;
        case 'coat':
          colour = tone(dyed, lerp(0.74, 1.08, smoothstep(at.y, 1, 1.42)));
          break;
        case 'collar':
          colour = tone(wears.collar, 1);
          break;
        case 'white':
          colour =
            y > 1
              ? tone(y < 1.2 ? dyed : wears.shirt, 0.85)
              : tone(
                  wears.trousers,
                  lerp(0.8, 1.15, smoothstep(at.y, 0.42, 0.62)) *
                    // Between the legs it is dark.
                    lerp(0.6, 1, smoothstep(Math.abs(at.x), 0.01, 0.09)) *
                    lerp(1, 0.7, smoothstep(at.y, 0.6, 0.85)),
                );
          break;
        default:
          colour = shinColour(at, wears);
      }
      return {at, weights: leg, colour};
    });
    const into =
      part === 'coat' || (part === 'white' && y > 1 && y < 1.2)
        ? coat
        : part === 'skin' || part === 'scalp'
          ? sheets.skin
          : sheets.cloth;
    into.triangle(points[0]!, points[1]!, points[2]!);
    if (isCoat) trunk.push(points.map(p => p.at));
  }
  // Arms bare to the shoulder.
  for (const side of [-1, 1]) {
    if (!bare(side)) continue;
    const name = side > 0 ? 'l' : 'r';
    const run: readonly (readonly [number, number])[] = [
      [0.1, 0.08],
      [0.16, 0.1],
      [0.21, 0.1],
      [0.27, 0.086],
      [0.33, 0.076],
      [0.38, 0.076],
      [0.46, 0.062],
      [0.53, 0.058],
      [0.58, 0.06],
    ];
    const rows = run.map(([x, r]) =>
      ringX(side * x, r, r * 0.94, 10, (at, a) => ({
        at,
        weights:
          x > ELBOW - 0.06
            ? near(at)
            : x < 0.2
              ? mixWeights(
                  only(`clavicle_${name}`),
                  only(`upperarm_${name}`),
                  smoothstep(x, 0.12, 0.2),
                )
              : mixWeights(
                  only(`upperarm_${name}`),
                  only(`lowerarm_${name}`),
                  smoothstep(x, ELBOW - 0.08, ELBOW + 0.06),
                ),
        colour: tone(wears.skin, (Math.cos(a) < 0 ? 0.74 : 1.04) * 1),
      })),
    );
    tube(sheets.skin, rows);
    // The coat's edge round the shoulder.
    const edge = [
      [0.13, 0.1, 0.9],
      [0.17, 0.118, 1],
      [0.205, 0.116, 1.05],
      [0.215, 0.108, 0.6],
      [0.2, 0.09, 0.3],
    ].map(([x, r, k]) =>
      ringX(side * x!, r!, r! * 0.95, 12, at => ({
        at,
        weights: mixWeights(
          only(`clavicle_${name}`),
          only(`upperarm_${name}`),
          0.6 * smoothstep(x!, 0.12, 0.2),
        ),
        colour: tone(dyed, k!),
      })),
    );
    tube(coat, edge);
  }

  // The inside and the turned edge of each sleeve.
  for (const side of [-1, 1]) {
    if (bare(side)) continue;
    const end = SHOULDER + 0.3 * SLEEVE;
    const rows = [
      [end - 0.05, 0.072, 0.45],
      [end - 0.1, 0.05, 0.22],
    ].map(([x, r, k]) =>
      ringX(side * x!, r! * 1.06, r!, 12, at => ({
        at,
        weights: near(at),
        colour: tone(wears.shirt, k!),
      })),
    );
    tube(sheets.cloth, rows, true);
  }

  skirt(coat, sheets.cloth, wears, bone);
  sash(sheets.cloth, wears.sash, bone);
  wrapEnds(sheets.cloth, wears, bone);
  if (wears.apron) apron(sheets.cloth, wears.apron, bone);
  if (wears.straps) straps(sheets.cloth, wears.straps, trunk, near);
  if (wears.cape) cape(sheets.straw, bone);
  if (wears.armour) {
    armour(sheets.plates, sheets.cloth, wears.armour, trunk, bone);
  }
  if (wears.cloak) cloak(sheets.team, bone);

  const meshes: THREE.SkinnedMesh[] = [];
  const add = (sheet: Sheet, of: Stuff, owners = false): void => {
    if (sheet.empty) return;
    let material = stuff(of);
    if (owners) {
      const own = (material as THREE.MeshLambertMaterial).clone();
      own.color.set(team);
      material = own;
    }
    let mesh = body!;
    if (meshes.length === 0) {
      mesh.geometry = sheet.geometry();
      mesh.material = material;
      mesh.bind(skeleton, new THREE.Matrix4());
    } else {
      mesh = new THREE.SkinnedMesh(sheet.geometry(), material);
      mesh.bind(skeleton, new THREE.Matrix4());
      body!.parent!.add(mesh);
    }
    mesh.castShadow = mesh.receiveShadow = true;
    if (owners) mesh.userData['team'] = true;
    meshes.push(mesh);
  };
  add(sheets.skin, 'skin');
  add(sheets.cloth, 'cloth');
  add(sheets.team, 'cloth', true);
  add(sheets.plates, 'lacquer', true);
  add(sheets.straw, 'straw');
  return {meshes};
}

/** The skin at a place, `hair` of it under cropped hair. */
function skinColour(
  at: THREE.Vector3,
  wears: Wears,
  hair: number,
): THREE.Color {
  const colour = tone(wears.skin, 1);
  colour.lerp(new THREE.Color(wears.hair), 0.94 * hair);
  if (at.y > 1.5 && Math.abs(at.x) < 0.2) {
    // A face lit from over it and weathered: a little colour on the
    // cheekbones, shade in the cheeks under them, and dark under the jaw.
    const bump = (v: number, to: number, wide: number): number =>
      Math.exp(-(((v - to) / wide) ** 2));
    const side = Math.abs(at.x);
    const front = smoothstep(at.z, 0.03, 0.1);
    const cheek = bump(at.y, 1.64, 0.022) * bump(side, 0.067, 0.03) * front;
    colour.lerp(new THREE.Color(0xa8553a), 0.12 * cheek);
    const hollow = bump(at.y, 1.598, 0.024) * bump(side, 0.058, 0.022) * front;
    colour.lerp(tone(wears.skin, 0.62), 0.4 * hollow);
    // The eyes lie in the shade of the brow.
    const socket = bump(side, 0.044, 0.027) * bump(at.y, 1.674, 0.014) * front;
    colour.lerp(tone(wears.skin, 0.45), 0.58 * socket);
    // A shaven jaw and lip, never quite clean.
    const shaven =
      under(at.y, 1.61, 1.582) *
      smoothstep(at.y, 1.5, 1.52) *
      smoothstep(at.z, 0, 0.06) *
      (1 - hair);
    colour.lerp(new THREE.Color(0x2e2925), 0.17 * shaven);
    const jaw = under(at.y, 1.528, 1.503) * smoothstep(at.z, -0.02, 0.06);
    colour.lerp(new THREE.Color(0x5a3d2e), 0.18 * jaw);
    return colour.multiplyScalar(
      lerp(0.92, 1.06, smoothstep(at.y, 1.49, 1.54)),
    );
  }
  // Hands that have worked.
  const x = Math.abs(at.x);
  if (wears.bracers && x < 0.83) {
    // Iron splints on the cloth, along the arm.
    const splint = Math.sin(Math.atan2(at.z - ARM.z, at.y - ARM.y) * 5) > 0;
    const cuff = x > 0.79 ? 0.55 : 1;
    return tone(wears.bracers, (splint ? 1.15 : 0.75) * cuff);
  }
  colour.lerp(new THREE.Color(0x8a4a30), 0.35 * smoothstep(x, 0.76, 0.9));
  return colour.multiplyScalar(at.y < ARM.y - 0.01 ? 0.78 : 1.05);
}

/** Cloth wound up the shin, over a straw sandal. */
function shinColour(at: THREE.Vector3, wears: Wears): THREE.Color {
  if (at.y < 0.028) return tone(0x9c7a3c, 0.9);
  if (at.y < 0.1) return tone(0x6b4c32, 1.1);
  const turn = Math.sin(at.y * 105 + Math.atan2(at.z, at.x) * 1.0) > 0;
  return tone(
    wears.wraps,
    (turn ? 1 : 0.72) * lerp(0.7, 1, smoothstep(at.y, 0.1, 0.3)),
  );
}

/** A ring round the arm's line, which runs along x; its first point is on
 * top. */
function ringX(
  x: number,
  ry: number,
  rz: number,
  n: number,
  point: (at: THREE.Vector3, angle: number) => Point,
): Point[] {
  return Array.from({length: n}, (_, i) => {
    const a = (i / n) * TAU;
    return point(
      new THREE.Vector3(x, ARM.y + Math.cos(a) * ry, ARM.z + Math.sin(a) * rz),
      a,
    );
  });
}

/** The coat below the sash: it flares, falls in folds, and is open in front
 * where its left side crosses over its right. */
function skirt(cloth: Sheet, trim: Sheet, wears: Wears, bone: BoneOf): void {
  const around = 26;
  const open = 0.16;
  // A long one is cut wider, for the stride.
  const flare = 0.085 + 0.12 * clamp(0.6 - wears.hem, 0, 0.25);
  const rowsOf = (inside: boolean): Point[][] =>
    [1, 0.96, 0.66, 0.33, 0].map(t =>
      Array.from({length: around + 1}, (_, i) => {
        // From just left of the middle in front, round behind, to it again.
        const a = lerp(open * t, TAU + 0.22 - open * t * 2.2, i / around);
        const fold = Math.sin(a * 9 + 0.6) * 0.5 + Math.sin(a * 5) * 0.5;
        const over = i / around > 0.94 ? 0.014 : 0;
        const out = lerp(0.004, flare, t ** 1.15) + fold * 0.016 * t + over;
        const inset = inside ? 0.008 : 0;
        const at = round(
          a,
          lerp(WAIST, wears.hem, t) + (over && t > 0.9 ? 0.03 : 0),
          out - inset,
        );
        const k = (1 + fold * 0.3 * Math.min(1, t + 0.25)) * lerp(0.92, 0.7, t);
        return {
          at,
          weights: hanging(bone, at, 0.82 * smoothstep(t, 0, 0.75)),
          colour: tone(wears.cloth || 0xffffff, inside ? 0.28 : k),
        };
      }),
    );
  cloth.rows(rowsOf(false));
  cloth.rows(rowsOf(true).toReversed());
  // A band of the collar's cloth runs on down the edge that lies on top.
  const edge = rowsOf(false).map(row => {
    const [a, b] = [row[around - 1]!, row[around]!];
    const out = new THREE.Vector3(b.at.x, 0, b.at.z - TRUNK_Z)
      .normalize()
      .multiplyScalar(0.012);
    return [a, b].map((p): Point => ({
      ...p,
      at: p.at.clone().add(out),
      colour: tone(wears.collar, 1),
    }));
  });
  trim.rows(edge);
}

/** A cloth wound twice round the waist, knotted at the left hip. */
function sash(sheet: Sheet, hex: number, bone: BoneOf): void {
  const around = 18;
  const weights = settled([
    [bone('pelvis'), 0.35],
    [bone('spine_01'), 0.65],
  ]);
  const ring = (y: number, out: number, k: number): Point[] =>
    Array.from({length: around}, (_, i) => {
      const a = (i / around) * TAU;
      return {
        at: round(a, y + Math.sin(a) * 0.012, out),
        weights,
        colour: tone(hex, k),
      };
    });
  sheet.rows(
    [
      ring(0.968, 0.006, 0.45),
      ring(0.976, 0.026, 0.8),
      ring(1.004, 0.034, 1),
      ring(1.026, 0.022, 0.55),
      ring(1.048, 0.034, 1),
      ring(1.08, 0.028, 1.08),
      ring(1.09, 0.0, 0.6),
    ],
    true,
  );
  // The ends of the knot hang down on the hip.
  for (const [x, long, lean] of [
    [0.14, 0.2, 0.02],
    [0.175, 0.15, -0.035],
  ] as const) {
    const rows = [0, 0.15, 1].map(t =>
      [-1, 1].map((s): Point => {
        const at = new THREE.Vector3(
          x + s * 0.02 + t * 0.03,
          1.03 - long * t,
          0.1 + lean * t + 0.02 - s * 0.012 + 0.05 * Math.sqrt(t),
        );
        return {
          at,
          weights: hanging(bone, at, 0.3 * t),
          colour: tone(hex, 1 - 0.3 * t),
        };
      }),
    );
    sheet.rows(rows.toReversed());
    sheet.rows(rows);
  }
}

/** Cloth wound up each shin to under the knee, where a cord ties it. */
function wrapEnds(sheet: Sheet, wears: Wears, bone: BoneOf): void {
  for (const side of [-1, 1]) {
    const weights: Weights = [[bone(side > 0 ? 'calf_l' : 'calf_r'), 1]];
    const ring = (y: number, r: number, colour: THREE.Color): Point[] =>
      Array.from({length: 10}, (_, i) => {
        const a = (i / 10) * TAU;
        return {
          at: new THREE.Vector3(
            side * LEG.x + Math.sin(a) * r,
            // Wound on a slant.
            y + Math.sin(a + 0.6) * 0.009,
            // The calf is behind the bone.
            LEG.z - 0.006 + Math.cos(a) * r * (Math.cos(a) < 0 ? 1.22 : 0.98),
          ),
          weights,
          colour,
        };
      });
    const rows: Point[][] = [];
    const turns = 8;
    for (let t = 0; t < turns; t++) {
      const y = lerp(0.085, 0.425, t / turns);
      // Lean at the ankle, and the calf fullest two thirds of the way up.
      const up = (t + 0.5) / turns;
      const r = lerp(0.044, 0.064, up) + 0.02 * Math.sin(Math.PI * up ** 1.4);
      rows.push(
        ring(y, r, tone(wears.wraps, 0.62)),
        ring(y + 0.034, r + 0.006, tone(wears.wraps, 1.08)),
      );
    }
    rows.push(
      ring(0.424, 0.07, tone(wears.sash, 0.6)),
      ring(0.436, 0.084, tone(wears.sash, 1)),
      ring(0.452, 0.07, tone(wears.sash, 0.8)),
    );
    tube(sheet, rows);
  }
}

/** A band over each shoulder, from the back of the waist to the side under
 * the arm, lying on the coat as it is. */
function straps(
  sheet: Sheet,
  hex: number,
  trunk: readonly (readonly THREE.Vector3[])[],
  near: (at: THREE.Vector3) => Weights,
): void {
  const middle = 1.3;
  const steps = 14;
  const ray = new THREE.Ray();
  const hit = new THREE.Vector3();
  for (const side of [-1, 1]) {
    const rows: Point[][] = [];
    for (let i = 0; i <= steps; i++) {
      // Round over the shoulder, from below in front to below behind.
      const a = lerp(-0.62, Math.PI + 0.5, i / steps);
      const front = Math.cos(a) > 0 ? Math.max(0, -Math.sin(a) + 0.35) : 0;
      const x = 0.112 + 0.05 * front;
      const to = new THREE.Vector3(0, Math.sin(a), Math.cos(a));
      const row = [-0.021, 0, 0.021].map(across => {
        const from = new THREE.Vector3(side * (x + across), middle, TRUNK_Z);
        ray.set(from, to);
        let far = 0.12;
        for (const [p, q, r] of trunk) {
          if (ray.intersectTriangle(p!, q!, r!, false, hit)) {
            far = Math.max(far, hit.distanceTo(from));
          }
        }
        return {from, far, across};
      });
      // Stiff across: it lies on the highest place under it.
      const out = Math.max(...row.map(p => p.far));
      rows.push(
        row.map(({from, far, across}): Point => {
          const at = from.addScaledVector(
            to,
            Math.max(far, out - 0.012) + (across === 0 ? 0.016 : 0.007),
          );
          return {
            at,
            weights: near(at),
            colour: tone(hex, across ? 0.75 : 1.1),
          };
        }),
      );
    }
    sheet.rows(side > 0 ? rows : rows.map(row => row.toReversed()));
  }
}

function apron(sheet: Sheet, hex: number, bone: BoneOf): void {
  const across = 6;
  const rows = [1, 0.5, 0].map(t =>
    Array.from({length: across + 1}, (_, i) => {
      const a = lerp(-0.8, 0.8, i / across);
      const out = lerp(0.044, 0.17, t) + Math.sin(a * 8) * 0.006 * t;
      const at = round(a, lerp(1, 0.55, t), out);
      return {
        at,
        weights: hanging(bone, at, 0.82 * smoothstep(t, 0, 0.8)),
        colour: tone(hex, lerp(1.05, 0.66, t) * (1 + Math.sin(a * 8) * 0.12)),
      };
    }),
  );
  sheet.rows(rows);
  sheet.rows(rows.toReversed());
}

/** Layers of straw tied at the neck, down to the elbows and the loins. */
function cape(sheet: Sheet, bone: BoneOf): void {
  const around = 26;
  for (const [top, low, r0, r1] of [
    [1.36, 0.92, 0.2, 0.31],
    [1.47, 1.13, 0.085, 0.3],
  ] as const) {
    const rows = [1, 0.5, 0].map(t =>
      Array.from({length: around + 1}, (_, i) => {
        // Open in front.
        const a = lerp(0.45, TAU - 0.45, i / around);
        const ragged = t === 1 ? ((i * 7) % 5) * 0.016 : 0;
        const r = lerp(r0, r1, Math.sqrt(t));
        const at = new THREE.Vector3(
          Math.sin(a) * r * 1.02,
          lerp(top, low, t) + ragged,
          TRUNK_Z - 0.01 + Math.cos(a) * r * 0.82,
        );
        return {
          at,
          weights: settled([[bone('spine_03'), 1]]),
          colour: tone(
            0xffe9b8,
            lerp(1, 0.62, t) * (i % 2 ? 1.06 : 0.8) * fallOff(at),
          ),
          uv: [i / 5, t] as const,
        };
      }),
    );
    sheet.rows(rows);
    sheet.rows(rows.toReversed());
  }
}

/** A cloak from the shoulders, behind the banner's pole and full of wind. */
function cloak(sheet: Sheet, bone: BoneOf): void {
  const across = 14;
  const down = 7;
  const rowsOf = (inside: boolean): Point[][] =>
    Array.from({length: down + 1}, (_, r) => {
      const t = 1 - r / down;
      return Array.from({length: across + 1}, (_, i) => {
        const s = (i / across) * 2 - 1;
        const fold = Math.sin(s * 8 + t * 1.5);
        // Round the shoulders, and filled out from the middle.
        const at = new THREE.Vector3(
          -s * lerp(0.2, 0.4, t ** 0.8),
          lerp(1.44, 0.76, t) + 0.05 * t * s * s + 0.02 * t * fold,
          lerp(-0.1, -0.22, 1 - s * s) -
            0.46 * Math.sin(t * 1.45) * (1 - 0.35 * s * s) -
            0.022 * t * fold +
            (inside ? 0.008 : 0),
        );
        const k = (1 + 0.2 * fold * t) * lerp(1.15, 0.8, t);
        return {
          at,
          weights: [[bone('spine_03'), 1]] as const,
          colour: tone(0xffffff, inside ? 0.35 : k),
        };
      });
    });
  sheet.rows(rowsOf(false));
  sheet.rows(rowsOf(true).map(row => row.toReversed()));
}
