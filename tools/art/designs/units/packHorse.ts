/**
 * The pack horse: the samurai's horse with a wooden pack saddle and three
 * straw bales lashed on, one for each good it carries. Nobody rides it.
 *
 * A unit recipe is always a person from the pack, who may be mounted, so it
 * cannot say "a horse alone". Until it can, the default export adds no
 * recipe and `buildPackHorse` makes the unit.
 */
import * as THREE from 'three';
import type {Moment} from '../../lib/animals.ts';
import {STANDING} from '../../lib/animals.ts';
import type {ArtLibrary} from '../../lib/artLibrary.ts';
import {buildHorse} from '../../lib/horse.ts';
import {strap} from '../../lib/tack.ts';
import type {UnitRecipe} from '../../recipes/unitTypes.ts';

function lambert(color: number): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({
    color,
    flatShading: true,
    side: THREE.DoubleSide,
  });
}

const blanket = lambert(0x2c3b57);
const wood = lambert(0x7a5230);
const leather = lambert(0x3d2214);
const rope = lambert(0x6e5230);

const BALE = 'SM_Prop_StrawBag_01';
/** At this scale a bale is 0.78 m long and about 0.46 m thick. */
const BALE_SCALE = 0.5;
const BALE_RADIUS = 0.225;
/** The middle of the load, a little behind the rider's seat. */
const LOAD_AT = -0.08;

function shaded(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** The posed horse as plain triangles, for measuring (as lib/horse.ts does). */
function bake(root: THREE.Object3D): THREE.Mesh[] {
  root.updateMatrixWorld(true);
  const baked: THREE.Mesh[] = [];
  root.traverse(object => {
    if (!(object instanceof THREE.SkinnedMesh)) return;
    object.skeleton.update();
    const source = object.geometry as THREE.BufferGeometry;
    const geometry = source.clone();
    const position = geometry.getAttribute('position');
    const point = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(source.getAttribute('position'), i);
      object.applyBoneTransform(i, point);
      point.applyMatrix4(object.matrixWorld);
      position.setXYZ(i, point.x, point.y, point.z);
    }
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    baked.push(
      new THREE.Mesh(
        geometry,
        new THREE.MeshBasicMaterial({side: THREE.DoubleSide}),
      ),
    );
  });
  return baked;
}

/** Where the horse's body is, seen from a line along the middle of it. */
interface Body {
  /**
   * The point `lift` proud of the body that far along it and that far round
   * it, in turns: 0 is the +x flank, 0.25 the top of the back.
   */
  over(z: number, turn: number, lift?: number): THREE.Vector3;
  /** How far the flank stands out at a height. */
  halfWidth(y: number, z: number): number;
  /** The top of the back. */
  top(z: number): number;
}

function measure(horse: THREE.Object3D): Body {
  const meshes = bake(horse);
  const cast = (
    middle: THREE.Vector3,
    out: THREE.Vector3,
    reach: number,
  ): THREE.Vector3 | null => {
    const from = middle.clone().addScaledVector(out, reach);
    const ray = new THREE.Raycaster(from, out.clone().negate(), 0, reach);
    return ray.intersectObjects(meshes, false)[0]?.point ?? null;
  };
  const up = new THREE.Vector3(0, 1, 0);
  const heart = cast(new THREE.Vector3(), up, 4)!.y - 0.25;
  const over = (z: number, turn: number, lift = 0.018): THREE.Vector3 => {
    const angle = turn * Math.PI * 2;
    const out = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
    const middle = new THREE.Vector3(0, heart, z);
    // From close in, so the tail or the head is not met first.
    return (cast(middle, out, 0.7) ?? middle).addScaledVector(out, lift);
  };
  return {
    over,
    halfWidth: (y, z) =>
      cast(new THREE.Vector3(0, y, z), new THREE.Vector3(1, 0, 0), 0.8)?.x ?? 0,
    top: z => over(z, 0.25, 0).y,
  };
}

/** A band lying on the body between two turns, along the stations given. */
function band(
  body: Body,
  stations: readonly number[],
  from: number,
  to: number,
  material: THREE.Material,
  lift: number,
): THREE.Mesh {
  const steps = 20;
  const positions: number[] = [];
  const index: number[] = [];
  for (const z of stations) {
    for (let j = 0; j <= steps; j++) {
      const {x, y} = body.over(z, from + ((to - from) * j) / steps, lift);
      positions.push(x, y, z);
    }
  }
  for (let i = 0; i + 1 < stations.length; i++) {
    for (let j = 0; j < steps; j++) {
      const a = i * (steps + 1) + j;
      const b = a + steps + 1;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return shaded(geometry, material);
}

/** A round bar through the points, in straight lengths. */
function bar(
  points: readonly THREE.Vector3[],
  thick: number,
  material: THREE.Material,
): THREE.Group {
  const group = new THREE.Group();
  for (let i = 0; i + 1 < points.length; i++) {
    const piece = strap(points[i]!, points[i + 1]!, thick);
    piece.material = material;
    group.add(piece);
  }
  return group;
}

/**
 * A wooden crosstree before and behind the load, its horns standing up past
 * the bales, with a rail down each side joining them.
 */
function packSaddle(body: Body, front: number, back: number): THREE.Group {
  const group = new THREE.Group();
  for (const z of [front, back]) {
    for (const side of [1, -1]) {
      const turn = (t: number): number => (side === 1 ? t : 0.5 - t);
      const foot = body.over(z, turn(0.06), 0.045);
      const shoulder = body.over(z, turn(0.17), 0.045);
      const horn = new THREE.Vector3(-0.17 * side, body.top(z) + 0.27, z);
      // Side by side where they cross, so neither hides in the other.
      const aside = new THREE.Vector3(0, 0, 0.022 * side);
      group.add(
        bar(
          [foot, shoulder, horn].map(p => p.clone().add(aside)),
          0.055,
          wood,
        ),
      );
    }
  }
  for (const turn of [0.11, 0.39]) {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 5; i++) {
      points.push(body.over(back + ((front - back) * i) / 5, turn, 0.05));
    }
    group.add(bar(points, 0.06, wood));
  }
  return group;
}

const ROPE = 0.024;

/**
 * Points lying on a bale's own skin, round part of it across the horse, in
 * degrees from +x. Each is found by casting in towards the bale's middle.
 */
function round(
  bale: THREE.Object3D,
  z: number,
  from: number,
  to: number,
): THREE.Vector3[] {
  bale.updateMatrixWorld(true);
  const middle = new THREE.Vector3(bale.position.x, bale.position.y, z);
  // At least one step, so that a single point can be asked for too.
  const steps = Math.max(1, Math.ceil(Math.abs(to - from) / 12));
  return Array.from({length: steps + 1}, (_, i) => {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    const out = new THREE.Vector3(Math.cos(a), Math.sin(a), 0);
    const start = middle.clone().addScaledVector(out, 0.5);
    const ray = new THREE.Raycaster(start, out.clone().negate(), 0, 0.5);
    const hit = ray.intersectObject(bale, true)[0];
    // The rope's middle just under half its thickness proud of the straw.
    return (hit?.point ?? middle.clone().addScaledVector(out, BALE_RADIUS))
      .clone()
      .addScaledVector(out, ROPE * 0.4);
  });
}

/**
 * At each of two places along the load, a rope over the top bale and down to
 * both rails of the saddle, and one round each side bale with a short tie in
 * to the rail beside it. No rope crosses the air from bale to bale.
 */
function lashings(
  body: Body,
  top: THREE.Object3D,
  sides: readonly [THREE.Object3D, THREE.Object3D],
): THREE.Group {
  const group = new THREE.Group();
  for (const z of [LOAD_AT - 0.2, LOAD_AT + 0.2]) {
    // Where the side rails of the pack saddle run.
    const rail = (turn: number): THREE.Vector3 => body.over(z, turn, 0.05);
    group.add(
      bar([rail(0.11), ...round(top, z, -35, 215), rail(0.39)], ROPE, rope),
    );
    for (const [i, bale] of sides.entries()) {
      group.add(bar(round(bale, z, 0, 360), ROPE, rope));
      const knot = round(bale, z, i === 0 ? 125 : 55, i === 0 ? 125 : 55)[0]!;
      group.add(bar([knot, rail(i === 0 ? 0.11 : 0.39)], ROPE, rope));
    }
  }
  return group;
}

/** One bale against each flank, a third on top, each lashed on. */
async function load(library: ArtLibrary, body: Body): Promise<THREE.Group> {
  const group = new THREE.Group();
  const top = body.top(LOAD_AT);
  const sideY = top - 0.17;
  const flank = Math.max(
    ...[-0.2, 0, 0.2].map(dz => body.halfWidth(sideY, LOAD_AT + dz)),
  );
  // Pressed a little into the blanket, as a lashed bale sits.
  const sideX = flank + BALE_RADIUS * 0.85;
  // Down on the blanket where the back is highest under it.
  const highest = Math.max(
    ...[-0.36, -0.18, 0, 0.18, 0.36].map(dz => body.top(LOAD_AT + dz)),
  );
  const topY = highest + BALE_RADIUS + 0.012;
  const lay = async (x: number, y: number): Promise<THREE.Object3D> => {
    const bale = await library.piece(BALE);
    bale.scale.setScalar(BALE_SCALE);
    bale.position.set(x, y, LOAD_AT);
    group.add(bale);
    return bale;
  };
  const east = await lay(sideX, sideY);
  const west = await lay(-sideX, sideY);
  const upper = await lay(0, topY);
  // The back dips under the top bale: a wooden block near each end fills it.
  for (const z of [LOAD_AT - 0.24, LOAD_AT + 0.24]) {
    const foot = body.top(z) - 0.03;
    const height = topY - BALE_RADIUS + 0.025 - foot;
    const block = shaded(new THREE.BoxGeometry(0.3, height, 0.08), wood);
    block.position.set(0, foot + height / 2, z);
    group.add(block);
  }
  group.add(lashings(body, upper, [east, west]));
  return group;
}

/** From the bit back along one side of the neck, never through it. */
function leadRope(
  body: Body,
  bit: THREE.Vector3,
  tie: THREE.Vector3,
  side: number,
): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= 8; i++) {
    const point = bit.clone().lerp(tie, i / 8);
    if (i > 0 && i < 8) {
      point.x = Math.max(point.x, body.halfWidth(point.y, point.z) + 0.02);
    }
    point.x *= side;
    points.push(point);
  }
  return points;
}

/** A pack horse in metres, facing +z, hooves on the ground. With
 * `loaded` false it carries nothing: the saddle alone. */
export async function buildPackHorse(
  library: ArtLibrary,
  moment: Moment = STANDING,
  loaded = true,
): Promise<THREE.Group> {
  const horse = await buildHorse(moment);
  const unit = new THREE.Group();
  unit.name = 'packHorse';
  // The model alone: the first child. The rest is the riding saddle.
  const model = horse.object.children[0]!;
  unit.add(model);
  const body = measure(unit);
  const saddleCloth = band(
    body,
    [-0.5, -0.4, -0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3],
    -0.06,
    0.56,
    blanket,
    0.022,
  );
  // The game colours it by its owner.
  saddleCloth.userData['team'] = true;
  unit.add(
    saddleCloth,
    band(body, [0, 0.04, 0.08], -0.25, 0.75, leather, 0.026),
    packSaddle(body, LOAD_AT + 0.43, LOAD_AT - 0.43),
  );
  if (loaded) unit.add(await load(library, body));
  // The lead rope, looped up out of the way onto the front crosstree.
  const tie = new THREE.Vector3(
    0.13,
    body.top(LOAD_AT + 0.43) + 0.2,
    LOAD_AT + 0.43,
  );
  for (const side of [1, -1]) {
    unit.add(bar(leadRope(body, horse.bit, tie, side), 0.018, rope));
  }
  return unit;
}

export default [] as readonly UnitRecipe[];
