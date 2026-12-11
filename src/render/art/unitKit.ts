/**
 * Every kind of person, the horses and the boat, ready for the instanced
 * walkers: one skinned geometry each, with all it wears and holds bound to a
 * bone, and the bone texture of its clips (clips.ts for people,
 * horseGait.ts for the horse).
 */
import * as THREE from 'three';
import {STANDING} from '../../../tools/art/lib/animals.ts';
import type {ArtLibrary} from '../../../tools/art/lib/artLibrary.ts';
import {
  atNock,
  BOW_STRING,
  buildArrow,
  NOCK,
} from '../../../tools/art/lib/bow.ts';
import {
  bareHorse,
  buildHorse,
  holdHorse,
  type Horse,
} from '../../../tools/art/lib/horse.ts';
import {COATS} from '../../../tools/art/lib/horseShape.ts';
import {strap} from '../../../tools/art/lib/tack.ts';
import {buildUnit, seat, stirrups} from '../../../tools/art/lib/unit.ts';
import {UNIT_RECIPES} from '../../../tools/art/recipes/units.ts';
import type {UnitRecipe} from '../../../tools/art/recipes/unitTypes.ts';
import {buildPackHorse, buildBoat} from '../../../tools/art/views/fleet.ts';
import {PROFESSION_DEFS} from '../../sim/defs/professions.ts';
import * as Job from '../../sim/ids/professionIdEnum.ts';
import {cradles} from '../carryOut.ts';
import {bakeBones, bakePoses, type BoneBake} from '../walker/bakeBones.ts';
import type {ArtAtlas} from './atlas.ts';
import {bakeGroup, bakeMesh, merged} from './bake.ts';
import {CRADLE_SEAT, holdOf, lookOf} from './carryClips.ts';
import {clipsFor, swingOf, workStyles, type Mover, type Role} from './clips.ts';
import {horseClips} from './horseGait.ts';
import {rigOf} from './rig.ts';
import {heldTool} from './toolSwing.ts';
import {makeWildlifeKit, type WildlifeKit} from './wildlifeKit.ts';

/** Baked frames a second: plenty for people this small on screen. */
const FPS = 24;

/** Places on a person where a carried good may go, as matrices in the bind
 * space of the chest bone: multiplied after that bone's, they sit level with
 * the body at the design's pose. */
export interface Anchors {
  /** One in each tub of the carrying pole. */
  tubs: THREE.Matrix4[];
  /** Between the ends of each pair of the pole's cords. */
  slings: THREE.Matrix4[];
  /** On the ledge of the carrier's back frame. */
  frame: THREE.Matrix4[];
  /** On the back of anyone else. */
  back: THREE.Matrix4[];
  /** In both arms before the belly. */
  arms: THREE.Matrix4[];
}

export interface PersonModel {
  key: string;
  geometry: THREE.BufferGeometry;
  /** The same person in other clothes, moved by the same bake. */
  others: readonly THREE.BufferGeometry[];
  bake: BoneBake;
  chest: number;
  /** The left hand's bone, and its joint in that bone's bind space. */
  hand: number;
  handAt: THREE.Vector3;
  /** The hand that takes a load up (art/carryClips.ts): its bone and its
   * wrist there, and how far to the left of the wrist the middle of the load
   * is as the hands come down on it, in metres. */
  hold: {bone: number; at: THREE.Vector3; aside: number};
  /** The left foot and the right: its bone, and the middle of its sole as
   * the person stands, on the ground, where the mesh has it. Moved by the
   * bake, it is where the foot is in any clip (peopleLayer.ts), which is
   * where its print belongs. */
  feet: readonly [Sole, Sole];
  anchors: Anchors;
  triangles: number;
}

export interface Sole {
  bone: number;
  at: THREE.Vector3;
}

export interface HorseModel {
  geometry: THREE.BufferGeometry;
  bake: BoneBake;
  triangles: number;
}

/** The horses of one coat. */
export interface HorseCoat {
  /** Saddled, for the samurai. */
  ridden: HorseModel;
  /** With its pack saddle alone: what it carries is drawn on it as goods
   * (peopleLayer.ts). */
  bare: HorseModel;
  /** With nothing on it: a horse that is a good, being brought along. */
  loose: HorseModel;
}

export interface HorseKit {
  /** One for each coat (tools/art/lib/horseShape.ts), the bay first. */
  coats: readonly HorseCoat[];
  /** One bake of the clips serves them all. */
  bake: BoneBake;
  /** The bone of the back, which the rider and the packs go with. */
  back: number;
  /** Undoes the back's pose while standing, which all was fitted to. */
  standing: THREE.Matrix4;
  /** The head's bone, and the bit in its bind space, for the reins. */
  head: number;
  bit: THREE.Vector3;
  /** Where goods lie on the pack saddle, in the back bone's bind space. */
  packs: THREE.Matrix4[];
}

export interface UnitKit {
  people: ReadonlyMap<string, PersonModel>;
  horses: HorseKit;
  /** In metres, bow to +z. */
  boat: THREE.BufferGeometry;
  /** One rein: a metre of strap up the y axis. */
  rein: THREE.BufferGeometry;
  /** An arrow from a watchtower, in metres, its nock at the middle and its
   * head to +z. */
  arrow: THREE.BufferGeometry;
  /** The deer and the fox that wander the map (wildlifeKit.ts). Absent from
   * a pack made before they were. */
  wildlife?: WildlifeKit;
}

/** The design keys the game draws: the carrier's three looks, a worker for each
 * trade, and the soldiers. */
export function personKeys(): string[] {
  return [
    'carrier',
    'carrierPole',
    'carrierSling',
    ...PROFESSION_DEFS.filter(d => d.id !== Job.none).map(d => d.key),
    'ashigaru',
    'musketeer',
    'samurai',
    'archer',
  ];
}

function roleOf(key: string): Role {
  if (key === 'ashigaru' || key === 'musketeer' || key === 'archer') return key;
  return key === 'samurai' ? 'rider' : 'civilian';
}

function skinned(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const found: THREE.SkinnedMesh[] = [];
  root.traverse(object => {
    if (object instanceof THREE.SkinnedMesh) found.push(object);
  });
  return found;
}

/** The skeleton with one bone more, bound as it stands now. */
/** The skeleton with the bones a design adds to the pack's: the tool's in
 * the right hand (toolSwing.ts) and the bow's nock (lib/bow.ts). */
function withBones(
  skeleton: THREE.Skeleton,
  root: THREE.Object3D,
  tool: THREE.Bone | undefined,
): THREE.Skeleton {
  const nock = root.getObjectByName(NOCK);
  const more = [tool, nock instanceof THREE.Bone ? nock : undefined].filter(
    (b): b is THREE.Bone => b !== undefined,
  );
  if (more.length === 0) return skeleton;
  return new THREE.Skeleton(
    [...skeleton.bones, ...more],
    [
      ...skeleton.boneInverses,
      ...more.map(b => b.matrixWorld.clone().invert()),
    ],
  );
}

/** A bowstring goes with the bow but at its nocking point, which goes with
 * the nock's bone: so the string is drawn as the bone is. `matrix` took the
 * string's own space into its bone's bind space. */
function drawString(
  part: THREE.BufferGeometry,
  string: THREE.Object3D,
  matrix: THREE.Matrix4,
  skeleton: THREE.Skeleton,
  nock: number,
): void {
  const position = part.getAttribute('position') as THREE.BufferAttribute;
  const index = part.getAttribute('skinIndex') as THREE.BufferAttribute;
  const local = matrix.clone().invert();
  const toNock = toBind(skeleton, nock).multiply(string.matrixWorld);
  const p = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).applyMatrix4(local);
    if (!atNock(p.y)) continue;
    p.applyMatrix4(toNock);
    position.setXYZ(i, p.x, p.y, p.z);
    index.setX(i, nock);
  }
}

/** Binds every vertex of a rigid part to one bone alone. */
function bindTo(geometry: THREE.BufferGeometry, bone: number): void {
  const n = geometry.getAttribute('position').count;
  const index = new Float32Array(n * 4);
  const weight = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    index[i * 4] = bone;
    weight[i * 4] = 1;
  }
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
}

/** Takes a point or a thing, placed in the world as the skeleton now stands,
 * into the bind space of one of its bones. */
function toBind(skeleton: THREE.Skeleton, bone: number): THREE.Matrix4 {
  return new THREE.Matrix4()
    .multiplyMatrices(
      skeleton.bones[bone]!.matrixWorld,
      skeleton.boneInverses[bone]!,
    )
    .invert();
}

/** The nearest bone of the skeleton that a thing hangs from, or -1. */
function boneAbove(skeleton: THREE.Skeleton, object: THREE.Object3D): number {
  for (let at = object.parent; at; at = at.parent) {
    const found = skeleton.bones.indexOf(at as THREE.Bone);
    if (found >= 0) return found;
  }
  return -1;
}

/**
 * One geometry from a posed, skinned thing and the rigid things on it: the
 * skinned meshes as they were bound, and each rigid one bound to the bone it
 * hangs from, or to `fallback` where it hangs from none.
 */
function skinnedGeometry(
  root: THREE.Object3D,
  skeleton: THREE.Skeleton,
  atlas: ArtAtlas,
  fallback: number,
): THREE.BufferGeometry {
  root.updateMatrixWorld(true);
  const names = skeleton.bones.map(b => b.name);
  const parts: THREE.BufferGeometry[] = [];
  root.traverseVisible(object => {
    if (!(object instanceof THREE.Mesh)) return;
    if (object instanceof THREE.SkinnedMesh) {
      const own = object.skeleton.bones;
      for (const part of bakeMesh(object, object.bindMatrix, atlas)) {
        // Meshes of one character may list the same bones in other orders.
        const index = part.getAttribute('skinIndex') as THREE.BufferAttribute;
        for (let i = 0; i < index.array.length; i++) {
          const name = own[index.array[i]!]!.name;
          index.array[i] = Math.max(0, names.indexOf(name));
        }
        parts.push(part);
      }
      return;
    }
    let bone = boneAbove(skeleton, object);
    if (bone < 0) bone = fallback;
    const matrix = toBind(skeleton, bone).multiply(object.matrixWorld);
    const nock = object.name === BOW_STRING ? names.indexOf(NOCK) : -1;
    for (const part of bakeMesh(object, matrix, atlas)) {
      bindTo(part, bone);
      if (nock >= 0) drawString(part, object, matrix, skeleton, nock);
      parts.push(part);
    }
  });
  const geometry = merged(parts);
  // The walkers colour by the owner where this says (walker/).
  const art = geometry.getAttribute('aArt') as THREE.BufferAttribute;
  const mask = new Float32Array(art.count);
  for (let i = 0; i < art.count; i++) mask[i] = art.getY(i);
  geometry.setAttribute('tintMask', new THREE.BufferAttribute(mask, 1));
  return geometry;
}

function jointAt(body: THREE.Object3D, name: string): THREE.Vector3 {
  const bone = body.getObjectByName(name);
  if (!bone) throw new Error(`no bone called ${name}`);
  return bone.getWorldPosition(new THREE.Vector3());
}

/** Metres up from the lowest of a foot that still count as its sole. */
const SOLE_DEEP = 0.04;

/** The middle of the sole of the foot that `bones` move (the foot's and its
 * toes'), on the ground: of the lowest of what they move most. */
function soleOf(
  geometry: THREE.BufferGeometry,
  foot: number,
  bones: readonly number[],
): Sole {
  const position = geometry.getAttribute('position');
  const index = geometry.getAttribute('skinIndex');
  const weight = geometry.getAttribute('skinWeight');
  const mine: number[] = [];
  let low = Infinity;
  for (let i = 0; i < position.count; i++) {
    let most = 0;
    for (let k = 1; k < 4; k++) {
      if (weight.getComponent(i, k) > weight.getComponent(i, most)) most = k;
    }
    if (!bones.includes(index.getComponent(i, most))) continue;
    mine.push(i);
    low = Math.min(low, position.getY(i));
  }
  if (mine.length === 0) throw new Error('a foot that moves nothing');
  const box = new THREE.Box2();
  const at = new THREE.Vector2();
  for (const i of mine) {
    if (position.getY(i) > low + SOLE_DEEP) continue;
    box.expandByPoint(at.set(position.getX(i), position.getZ(i)));
  }
  box.getCenter(at);
  return {bone: foot, at: new THREE.Vector3(at.x, 0, at.y)};
}

function anchorsOf(
  body: THREE.Object3D,
  skeleton: THREE.Skeleton,
  chest: number,
): Anchors {
  const spine = jointAt(body, 'spine_03');
  const bind = toBind(skeleton, chest);
  const at = (x: number, y: number, z: number): THREE.Matrix4 =>
    bind
      .clone()
      .multiply(
        new THREE.Matrix4().makeTranslation(
          spine.x + x,
          spine.y + y,
          spine.z + z,
        ),
      );
  return {
    // Both from designs/units/carrier.ts. The tubs are measured on the pole's
    // piece: their middles stand 0.58 to each side, and their rims 0.51 under
    // the joint. The right is filled first: that is the hand that takes a
    // load (carryClips.ts).
    tubs: [at(-0.58, -0.56, -0.055), at(0.58, -0.56, -0.055)],
    // The cords end 0.48 under the joint, one 0.19 to each side of there.
    slings: [at(-0.58, -0.47, -0.055), at(0.58, -0.47, -0.055)],
    // The top of the frame's ledge.
    frame: [at(0, -0.295, -0.325)],
    back: [at(0, -0.14, -0.34)],
    arms: [at(0, CRADLE_SEAT.up, CRADLE_SEAT.ahead)],
  };
}

async function person(
  library: ArtLibrary,
  atlas: ArtAtlas,
  recipe: UnitRecipe,
  /** Gets what a rider's pose places but the saddle holds. */
  saddle: THREE.Group,
): Promise<PersonModel> {
  const role = roleOf(recipe.key);
  // The rider without its horse, which is a walker of its own.
  const onFoot = {...recipe, mounted: false};
  const unit = await buildUnit(library, onFoot, 0xffffff);
  const body = unit.children[0]!;
  if (role === 'rider') {
    seat(body);
    saddle.add(stirrups(body));
  }
  await library.texturesReady();
  unit.updateMatrixWorld(true);
  const tool = heldTool(unit);
  const skeleton = withBones(skinned(unit)[0]!.skeleton, unit, tool?.bone);
  const index = (name: string): number => {
    const found = skeleton.bones.findIndex(b => b.name === name);
    if (found < 0) throw new Error(`no bone called ${name}`);
    return found;
  };
  const chest = index('spine_03');
  const hand = index('hand_l');
  const handAt = jointAt(body, 'hand_l').applyMatrix4(toBind(skeleton, hand));
  const geometry = skinnedGeometry(unit, skeleton, atlas, index('pelvis'));
  const others: THREE.BufferGeometry[] = [];
  for (const clothes of recipe.others ?? []) {
    const other = await buildUnit(library, {...onFoot, ...clothes}, 0xffffff);
    if (role === 'rider') seat(other.children[0]!);
    await library.texturesReady();
    other.updateMatrixWorld(true);
    // With the tool's bone too, so that the clips swing it alike.
    const own = withBones(
      skinned(other)[0]!.skeleton,
      other,
      heldTool(other)?.bone,
    );
    others.push(skinnedGeometry(other, own, atlas, index('pelvis')));
  }
  const anchors = anchorsOf(body, skeleton, chest);
  const feet = (['l', 'r'] as const).map(side =>
    soleOf(geometry, index(`foot_${side}`), [
      index(`foot_${side}`),
      index(`ball_${side}`),
    ]),
  ) as [Sole, Sole];
  const works = workStyles(recipe.key);
  const mover: Mover = {
    role,
    work: works[0]!,
    works,
    swing: swingOf(recipe),
    tool,
    carries: lookOf(recipe.key),
    cradles: cradles(recipe.key),
  };
  const grip = holdOf(mover.swing);
  const gripBone = index(`hand_${grip.side}`);
  const hold = {
    bone: gripBone,
    at: jointAt(body, `hand_${grip.side}`).applyMatrix4(
      toBind(skeleton, gripBone),
    ),
    aside: grip.side === 'r' ? grip.apart : -grip.apart,
  };
  const bake = bakePoses(unit, skeleton, clipsFor(rigOf(unit), mover), FPS);
  return {
    key: recipe.key,
    geometry,
    others,
    bake,
    chest,
    hand,
    handAt,
    hold,
    feet,
    anchors,
    triangles: geometry.index!.count / 3,
  };
}

async function horses(
  library: ArtLibrary,
  atlas: ArtAtlas,
  /** The ridden horse's stirrups, placed under its rider's feet. */
  saddle: THREE.Group,
): Promise<HorseKit> {
  const made: {geometries: THREE.BufferGeometry[]; horse: Horse}[] = [];
  for (const coat of COATS) {
    const saddled = await buildHorse(STANDING, coat);
    // On the horse, so that they stay with it when the rider falls.
    saddled.object.add(saddle.clone());
    const bare = await buildPackHorse(library, STANDING, false, coat);
    const loose = bareHorse(coat);
    holdHorse(loose, STANDING);
    await library.texturesReady();
    const geometryOf = (thing: THREE.Object3D): THREE.BufferGeometry => {
      thing.updateMatrixWorld(true);
      const {skeleton} = skinned(thing)[0]!;
      const back = boneNamed(skeleton, 'Body');
      return skinnedGeometry(thing, skeleton, atlas, back);
    };
    // Rigid things are bound to the back as it stands, so every geometry is
    // made before the clips move the skeleton.
    made.push({
      geometries: [
        geometryOf(saddled.object),
        geometryOf(bare),
        geometryOf(loose.object),
      ],
      horse: saddled,
    });
  }
  const {object, skeleton, bit: standingBit} = made[0]!.horse;
  const back = boneNamed(skeleton, 'Body');
  const head = boneNamed(skeleton, 'Head');
  const bit = standingBit.clone().applyMatrix4(toBind(skeleton, head));
  // Where goods rest on the pack saddle: one against each flank, where the
  // design lashes its bales (designs/units/packHorse.ts), and two on top,
  // one before the other, lying across the back, so that a full load is
  // two high all round.
  const standingPose = toBind(skeleton, back);
  const packs = (
    [
      [0.53, 1.2, -0.08, 0],
      [-0.53, 1.2, -0.08, 0],
      [0, 1.68, 0.2, Math.PI / 2],
      [0, 1.68, -0.36, Math.PI / 2],
    ] as const
  ).map(([x, y, z, across]) =>
    standingPose
      .clone()
      .multiply(new THREE.Matrix4().makeTranslation(x, y, z))
      .multiply(new THREE.Matrix4().makeRotationY(across)),
  );
  // All the horses have the same skeleton, so one bake serves them.
  const bake = bakeBones(object, skeleton, horseClips(skeleton), FPS);
  const coats = made.map(({geometries}) => {
    const [ridden, bare, loose] = geometries.map(geometry => ({
      geometry,
      bake,
      triangles: geometry.index!.count / 3,
    })) as [HorseModel, HorseModel, HorseModel];
    return {ridden, bare, loose};
  });
  return {coats, bake, back, standing: standingPose, head, bit, packs};
}

function boneNamed(skeleton: THREE.Skeleton, name: string): number {
  const found = skeleton.bones.findIndex(b => b.name === name);
  if (found < 0) throw new Error(`the horse has no bone called ${name}`);
  return found;
}

export async function makeUnitKit(
  library: ArtLibrary,
  atlas: ArtAtlas,
): Promise<UnitKit> {
  const people = new Map<string, PersonModel>();
  // One at a time: posing shares the library's pieces.
  const saddle = new THREE.Group();
  for (const key of personKeys()) {
    const recipe = UNIT_RECIPES.find(r => r.key === key);
    if (!recipe) throw new Error(`no design for ${key}`);
    people.set(key, await person(library, atlas, recipe, saddle));
  }
  const horseKit = await horses(library, atlas, saddle);
  // Without the design's own load: the deck shows what is really aboard.
  const boatGroup = await buildBoat(library, 0xffffff, false);
  await library.texturesReady();
  // The design lies bow west; the game's things face +z.
  const boat = bakeGroup(boatGroup, atlas).rotateY(Math.PI / 2);
  const line = new THREE.Group();
  line.add(strap(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0), 0.03));
  const rein = bakeGroup(line, atlas);
  const flight = new THREE.Group();
  flight.add(await buildArrow());
  const arrow = bakeGroup(flight, atlas);
  const wildlife = await makeWildlifeKit(atlas);
  atlas.commit();
  return {people, horses: horseKit, boat, rein, arrow, wildlife};
}
