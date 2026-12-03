/**
 * Every kind of person, the horses and the boat, ready for the instanced
 * walkers: one skinned geometry each, with all it wears and holds bound to a
 * bone, and the bone texture of its clips (clips.ts for people; the horse
 * brings its own).
 */
import * as THREE from 'three';
import {STANDING} from '../../../tools/art/lib/animals.ts';
import type {ArtLibrary} from '../../../tools/art/lib/artLibrary.ts';
import {buildHorse} from '../../../tools/art/lib/horse.ts';
import {strap} from '../../../tools/art/lib/tack.ts';
import {buildUnit, seat, stirrups} from '../../../tools/art/lib/unit.ts';
import {UNIT_RECIPES} from '../../../tools/art/recipes/units.ts';
import type {UnitRecipe} from '../../../tools/art/recipes/unitTypes.ts';
import {buildPackHorse, buildBoat} from '../../../tools/art/views/fleet.ts';
import {PROFESSION_DEFS} from '../../sim/defs/professions.ts';
import * as Job from '../../sim/ids/professionIdEnum.ts';
import {bakeBones, bakePoses, type BoneBake} from '../walker/bakeBones.ts';
import type {ArtAtlas} from './atlas.ts';
import {bakeGroup, bakeMesh, merged} from './bake.ts';
import {clipsFor, workStyle, type Mover, type Role} from './clips.ts';
import {horseGaits} from './horseGait.ts';
import {paletteReader, tintJacket} from './jacket.ts';
import {rigOf} from './rig.ts';
import {heldTool} from './toolSwing.ts';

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
}

export interface PersonModel {
  key: string;
  geometry: THREE.BufferGeometry;
  bake: BoneBake;
  chest: number;
  /** The left hand's bone, and its joint in that bone's bind space. */
  hand: number;
  handAt: THREE.Vector3;
  anchors: Anchors;
  triangles: number;
}

export interface HorseModel {
  geometry: THREE.BufferGeometry;
  bake: BoneBake;
  triangles: number;
}

export interface HorseKit {
  /** Saddled, for the samurai. */
  ridden: HorseModel;
  /** With its pack saddle alone: what it carries is drawn on it as goods
   * (peopleLayer.ts). */
  bare: HorseModel;
  /** With nothing on it: a horse that is a good, being brought along. */
  loose: HorseModel;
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
  ];
}

function roleOf(key: string): Role {
  if (key === 'ashigaru' || key === 'musketeer') return key;
  return key === 'samurai' ? 'rider' : 'civilian';
}

/** How far each arm may swing: not one that holds or steadies something. */
function swingOf(recipe: UnitRecipe): Mover['swing'] {
  const free = (side: 'l' | 'r'): number => {
    const hand = `hand_${side}` as const;
    const grip = recipe.hands?.[hand];
    if (grip && grip !== 'open') return 0;
    return recipe.items.some(item => item.on === hand) ? 0 : 1;
  };
  return {l: free('l'), r: free('r')};
}

function skinned(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const found: THREE.SkinnedMesh[] = [];
  root.traverse(object => {
    if (object instanceof THREE.SkinnedMesh) found.push(object);
  });
  return found;
}

/** The skeleton with one bone more, bound as it stands now. */
function withBone(
  skeleton: THREE.Skeleton,
  bone: THREE.Bone | undefined,
): THREE.Skeleton {
  if (!bone) return skeleton;
  return new THREE.Skeleton(
    [...skeleton.bones, bone],
    [...skeleton.boneInverses, bone.matrixWorld.clone().invert()],
  );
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
    for (const part of bakeMesh(object, matrix, atlas)) {
      bindTo(part, bone);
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

/** Gives a settler's jacket to its owner: the designs give only soldiers a
 * banner, and everybody's side has to show. */
function ownJacket(
  geometry: THREE.BufferGeometry,
  body: THREE.SkinnedMesh,
  atlas: ArtAtlas,
  key: string,
): void {
  const palette = ([body.material].flat()[0] as THREE.MeshLambertMaterial).map!;
  const tinted = tintJacket(
    geometry,
    atlas.layerOf(palette, false),
    paletteReader(palette.image as HTMLCanvasElement),
  );
  if (tinted === 0) console.warn(`${key} shows no owner: no jacket found`);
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
    // the joint.
    tubs: [at(0.58, -0.56, -0.055), at(-0.58, -0.56, -0.055)],
    // The cords end 0.48 under the joint, one 0.19 to each side of there.
    slings: [at(0.58, -0.47, -0.055), at(-0.58, -0.47, -0.055)],
    // The top of the frame's ledge.
    frame: [at(0, -0.295, -0.325)],
    back: [at(0, -0.14, -0.34)],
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
  const unit = await buildUnit(library, {...recipe, mounted: false}, 0xffffff);
  const body = unit.children[0]!;
  if (role === 'rider') {
    seat(body);
    saddle.add(stirrups(body));
  }
  await library.texturesReady();
  unit.updateMatrixWorld(true);
  const tool = heldTool(unit);
  const skeleton = withBone(skinned(unit)[0]!.skeleton, tool?.bone);
  const index = (name: string): number => {
    const found = skeleton.bones.findIndex(b => b.name === name);
    if (found < 0) throw new Error(`no bone called ${name}`);
    return found;
  };
  const chest = index('spine_03');
  const hand = index('hand_l');
  const handAt = jointAt(body, 'hand_l').applyMatrix4(toBind(skeleton, hand));
  const geometry = skinnedGeometry(unit, skeleton, atlas, index('pelvis'));
  if (role === 'civilian') {
    ownJacket(geometry, skinned(unit)[0]!, atlas, recipe.key);
  }
  const anchors = anchorsOf(body, skeleton, chest);
  const mover: Mover = {
    role,
    work: workStyle(recipe.key),
    swing: swingOf(recipe),
    tool,
  };
  const bake = bakePoses(unit, skeleton, clipsFor(rigOf(unit), mover), FPS);
  return {
    key: recipe.key,
    geometry,
    bake,
    chest,
    hand,
    handAt,
    anchors,
    triangles: geometry.index!.count / 3,
  };
}

/** The bone that most moves the top of a standing horse's back, where a
 * saddle lies: what moves the triangle met coming straight down on it. */
function backBone(meshes: readonly THREE.SkinnedMesh[]): number {
  for (const mesh of meshes) {
    mesh.skeleton.update();
    // As it stands now, not as it was bound.
    mesh.computeBoundingSphere();
  }
  const down = new THREE.Vector3(0, -1, 0);
  // A few places along the saddle, in case one falls between two parts.
  for (const z of [-0.08, 0, 0.1, -0.2, 0.2]) {
    const ray = new THREE.Raycaster(new THREE.Vector3(0.01, 6, z), down);
    const hit = ray.intersectObjects([...meshes], false)[0];
    if (!hit?.face) continue;
    const {geometry, skeleton} = hit.object as THREE.SkinnedMesh;
    const index = geometry.getAttribute('skinIndex');
    const amount = geometry.getAttribute('skinWeight');
    const weight = new Map<string, number>();
    for (const vertex of [hit.face.a, hit.face.b, hit.face.c]) {
      for (let k = 0; k < 4; k++) {
        const name = skeleton.bones[index.getComponent(vertex, k)]!.name;
        weight.set(
          name,
          (weight.get(name) ?? 0) + amount.getComponent(vertex, k),
        );
      }
    }
    const [name] = [...weight].sort((a, b) => b[1] - a[1])[0]!;
    return meshes[0]!.skeleton.bones.findIndex(b => b.name === name);
  }
  throw new Error('no back to be found on the horse');
}

/** The pack's own clips the horse plays; its gaits are made (horseGait.ts). */
const HORSE_CLIPS = ['Idle', 'Death'];

async function horses(
  library: ArtLibrary,
  atlas: ArtAtlas,
  /** The ridden horse's stirrups, placed under its rider's feet. */
  saddle: THREE.Group,
): Promise<HorseKit> {
  const saddled = await buildHorse(STANDING);
  const root = saddled.object;
  root.updateMatrixWorld(true);
  const meshes = skinned(root);
  const {skeleton} = meshes[0]!;
  const back = backBone(meshes);
  const headAt = skeleton.bones.findIndex(b => b.name === 'Head');
  const head = headAt < 0 ? back : headAt;
  const bit = saddled.bit.clone().applyMatrix4(toBind(skeleton, head));
  // On the horse, so that they stay with it when the rider falls.
  root.add(saddle);
  const bare = await buildPackHorse(library, STANDING, false);
  const loose = (await buildHorse(STANDING)).object.children[0]!;
  await library.texturesReady();
  const geometryOf = (thing: THREE.Object3D): THREE.BufferGeometry => {
    thing.updateMatrixWorld(true);
    return skinnedGeometry(thing, skinned(thing)[0]!.skeleton, atlas, back);
  };
  // Rigid things are bound to the back as it stands, so every geometry is
  // made before the clips move the skeleton.
  const geometries = [geometryOf(root), geometryOf(bare), geometryOf(loose)];
  // Where goods rest on the pack saddle: one against each flank and one on
  // top, where the design lashes its bales (designs/units/packHorse.ts).
  const standingPose = toBind(skeleton, back);
  const packs = (
    [
      [0.46, 1.17, -0.08],
      [-0.46, 1.17, -0.08],
      [0, 1.64, -0.08],
    ] as const
  ).map(([x, y, z]) =>
    standingPose.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z)),
  );
  const clips = HORSE_CLIPS.map(name => {
    const clip = THREE.AnimationClip.findByName(
      saddled.clips as THREE.AnimationClip[],
      name,
    );
    if (!clip) throw new Error(`the horse has no clip called ${name}`);
    return clip;
  });
  // Made while the horse stands, as they measure it so.
  const gaits = horseGaits(root, saddled.clips);
  // All three horses are clones of one model, so one bake serves them.
  const bake = bakeBones(root, skeleton, [...clips, ...gaits], FPS);
  const [ridden, packBare, free] = geometries.map(geometry => ({
    geometry,
    bake,
    triangles: geometry.index!.count / 3,
  })) as [HorseModel, HorseModel, HorseModel];
  return {
    ridden,
    bare: packBare,
    loose: free,
    back,
    standing: standingPose,
    head,
    bit,
    packs,
  };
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
  atlas.commit();
  return {people, horses: horseKit, boat, rein};
}
