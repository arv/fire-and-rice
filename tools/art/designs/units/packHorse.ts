/**
 * The pack horse: the samurai's horse with a straw mat, a cloth of the
 * owner's colour and a wooden pack saddle, and three straw bales lashed on,
 * one for each good it carries. Nobody rides it.
 *
 * A unit recipe is always a person from the pack, who may be mounted, so it
 * cannot say "a horse alone". Until it can, the default export adds no
 * recipe and `buildPackHorse` makes the unit.
 */
import * as THREE from 'three';
import type {Moment} from '../../lib/animals.ts';
import {STANDING} from '../../lib/animals.ts';
import type {ArtLibrary} from '../../lib/artLibrary.ts';
import {bareHorse, holdHorse} from '../../lib/horse.ts';
import {horseField, onSkin, type Coat} from '../../lib/horseShape.ts';
import {Cloth, leadRope, onBack, packTack} from '../../lib/horseTack.ts';
import {strap} from '../../lib/tack.ts';
import type {UnitRecipe} from '../../recipes/unitTypes.ts';

function lambert(color: number): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({
    color,
    flatShading: true,
    side: THREE.DoubleSide,
  });
}

const wood = lambert(0x8a5d36);
const rope = lambert(0x8a6c40);

const BALE = 'SM_Prop_StrawBag_01';
/** At this scale a bale is 0.78 m long and about 0.46 m thick. */
const BALE_SCALE = 0.5;
const BALE_RADIUS = 0.225;
/** The middle of the load, a little behind the rider's seat. */
const LOAD_AT = -0.08;
/** How far the cloths lie off the hair. */
const CLOTH = 0.045;

function shaded(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** The point `lift` proud of the body that far along it and that far round
 * it, in turns: 0 is the +x flank, 0.25 the top of the back. */
const over = (z: number, turn: number, lift: number): THREE.Vector3 =>
  onSkin(z, turn, lift);

/** The top of the back. */
const top = (z: number): number => onSkin(z, 0.25).y;

/** How far the cloth on a flank stands out at a height. */
function halfWidth(y: number, z: number): number {
  let x = 0.6;
  while (x > 0 && horseField(x, y, z) > 0) x -= 0.004;
  return x + CLOTH;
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
function packSaddle(front: number, back: number): THREE.Group {
  const group = new THREE.Group();
  for (const z of [front, back]) {
    for (const side of [1, -1]) {
      const turn = (t: number): number => (side === 1 ? t : 0.5 - t);
      const foot = over(z, turn(0.06), 0.065);
      const shoulder = over(z, turn(0.17), 0.065);
      const horn = new THREE.Vector3(-0.17 * side, top(z) + 0.24, z);
      // Side by side where they cross, so neither hides in the other.
      const aside = new THREE.Vector3(0, 0, 0.022 * side);
      group.add(
        bar(
          [foot, shoulder, horn].map(p => p.clone().add(aside)),
          0.065,
          wood,
        ),
      );
    }
    // Bound with rope where the two cross.
    const tie = shaded(new THREE.CylinderGeometry(0.045, 0.045, 0.1, 6), rope);
    tie.position.set(0, top(z) + 0.165, z);
    tie.rotation.x = Math.PI / 2;
    group.add(tie);
  }
  for (const turn of [0.11, 0.39]) {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 5; i++) {
      points.push(over(back + ((front - back) * i) / 5, turn, 0.07));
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
  upper: THREE.Object3D,
  sides: readonly [THREE.Object3D, THREE.Object3D],
): THREE.Group {
  const group = new THREE.Group();
  for (const z of [LOAD_AT - 0.2, LOAD_AT + 0.2]) {
    // Where the side rails of the pack saddle run.
    const rail = (turn: number): THREE.Vector3 => over(z, turn, 0.07);
    group.add(
      bar([rail(0.11), ...round(upper, z, -35, 215), rail(0.39)], ROPE, rope),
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
async function load(library: ArtLibrary): Promise<THREE.Group> {
  const group = new THREE.Group();
  const sideY = top(LOAD_AT) - 0.2;
  const flank = Math.max(
    ...[-0.2, 0, 0.2].map(dz => halfWidth(sideY, LOAD_AT + dz)),
  );
  // Pressed a little into the cloth, as a lashed bale sits.
  const sideX = flank + BALE_RADIUS * 0.85;
  // Down on the cloth where the back is highest under it.
  const highest = Math.max(
    ...[-0.36, -0.18, 0, 0.18, 0.36].map(dz => top(LOAD_AT + dz)),
  );
  const topY = highest + CLOTH + BALE_RADIUS;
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
    const foot = top(z) - 0.03;
    const height = topY - BALE_RADIUS + 0.025 - foot;
    const block = shaded(new THREE.BoxGeometry(0.3, height, 0.08), wood);
    block.position.set(0, foot + height / 2, z);
    group.add(block);
  }
  group.add(lashings(upper, [east, west]));
  return group;
}

/** A pack horse in metres, facing +z, hooves on the ground. With
 * `loaded` false it carries nothing: the saddle alone. */
export async function buildPackHorse(
  library: ArtLibrary,
  moment: Moment = STANDING,
  loaded = true,
  coat: Coat = 'bay',
): Promise<THREE.Group> {
  const horse = bareHorse(coat);
  const unit = new THREE.Group();
  unit.name = 'packHorse';
  unit.add(horse.model);
  packTack(horse);
  const wooden = packSaddle(LOAD_AT + 0.4, LOAD_AT - 0.4);
  if (loaded) wooden.add(await load(library));
  onBack(horse, wooden);
  // The lead rope, looped up out of the way onto the front crosstree.
  const rein = new Cloth();
  leadRope(rein, [0.13, top(LOAD_AT + 0.4) + 0.17, LOAD_AT + 0.4]);
  rein.mesh(horse);
  holdHorse(horse, moment);
  return unit;
}

export default [] as readonly UnitRecipe[];
