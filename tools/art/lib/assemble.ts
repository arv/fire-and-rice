/** Turns a building recipe into a three.js group, in metres. */
import * as THREE from 'three';
import type {
  BlockPart,
  BuildingRecipe,
  FlagPart,
  Part,
  PiecePart,
  RoofKind,
} from '../recipes/types.ts';
import type {ArtLibrary} from './artLibrary.ts';
import {buildField} from './field.ts';
import {buildFish} from './fish.ts';
import {paintOver} from './paintOver.ts';
import {buildRoof, recover} from './roof.ts';
import {surfaceMaterial} from './surfaces.ts';
import {buildSweptRoof} from './sweptRoof.ts';

export interface BuildOptions {
  /** The owner's colour, for flags. */
  team: number;
  /** Cover every roof in this instead, to show another tier. */
  roof?: RoofKind;
  /** The painted style: tint and paint the pack's materials too. */
  painted?: boolean;
}

const RADIANS = Math.PI / 180;

/** A box's four walls only, cut into small squares, with no top and no
 * bottom: nothing flat of it shows where the ground falls away. */
function walls(): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(1, 1, 1, 8, 1, 8).translate(0, 0.5, 0);
  const index = box.index!.array;
  // BoxGeometry draws +x, -x, +y, -y, +z, -z, in that order; drop +y and -y.
  const kept: number[] = [];
  for (const g of box.groups) {
    if (g.materialIndex === 2 || g.materialIndex === 3) continue;
    for (let i = g.start; i < g.start + g.count; i++) kept.push(index[i]!);
  }
  box.setIndex(kept);
  box.clearGroups();
  return box;
}

const blocks = {
  box: new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
  // For a footing whose bottom follows the ground (src/render/art/artMaterial.ts).
  skirt: walls(),
  drum: new THREE.CylinderGeometry(0.5, 0.5, 1, 10).translate(0, 0.5, 0),
  point: new THREE.ConeGeometry(0.5, 1, 10, 1, true).translate(0, 0.5, 0),
  dome: new THREE.SphereGeometry(0.5, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2)
    // A hemisphere of radius half is half as tall as it is wide.
    .scale(1, 2, 1),
};

/** One copy of a material for each tint, so a whole roof shares it. */
const tints = new Map<string, THREE.Material>();

async function piece(
  library: ArtLibrary,
  part: PiecePart,
  roof?: RoofKind,
): Promise<THREE.Object3D> {
  const object = await library.piece(part.piece);
  if (part.surface) {
    const material = surfaceMaterial(part.surface);
    object.traverse(child => {
      if (child instanceof THREE.Mesh) child.material = material;
    });
  }
  if (part.tint) {
    const [r, g, b] = part.tint;
    object.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      const tinted = (m: THREE.Material): THREE.Material => {
        const key = `${m.uuid}:${r},${g},${b}`;
        let copy = tints.get(key);
        if (!copy) {
          copy = m.clone();
          (copy as THREE.MeshLambertMaterial).color.setRGB(r, g, b);
          tints.set(key, copy);
        }
        return copy;
      };
      child.material = Array.isArray(child.material)
        ? child.material.map(tinted)
        : tinted(child.material as THREE.Material);
    });
  }
  const holder = new THREE.Group();
  holder.add(object);
  holder.position.set(...part.at);
  holder.rotation.order = 'YXZ';
  holder.rotation.y = (part.turn ?? 0) * RADIANS;
  holder.rotation.x = (part.tilt?.[0] ?? 0) * RADIANS;
  holder.rotation.z = (part.tilt?.[1] ?? 0) * RADIANS;
  const scale = part.scale ?? 1;
  if (typeof scale === 'number') holder.scale.setScalar(scale);
  else holder.scale.set(...scale);
  // A preview of another tier covers a ready-made roof too.
  const covering = part.roofing && (roof ?? part.roofing);
  if (covering && covering !== 'tile') recover(library, holder, covering);
  return holder;
}

export function buildBlock(part: BlockPart, paint = false): THREE.Object3D {
  const mesh = new THREE.Mesh(
    blocks[part.block],
    surfaceMaterial(part.surface, paint),
  );
  mesh.position.set(...part.at);
  mesh.rotation.order = 'YXZ';
  mesh.rotation.set(
    (part.tilt?.[0] ?? 0) * RADIANS,
    (part.turn ?? 0) * RADIANS,
    (part.tilt?.[1] ?? 0) * RADIANS,
  );
  mesh.scale.set(...part.size);
  // The game keeps these apart (src/render/art/bake.ts).
  if (part.darkRoom) mesh.userData['darkRoom'] = true;
  mesh.castShadow = part.surface !== 'water';
  mesh.receiveShadow = true;
  return mesh;
}

const teamCloth = new Map<number, THREE.Material>();

function clothFor(team: number): THREE.Material {
  let material = teamCloth.get(team);
  if (!material) {
    material = new THREE.MeshLambertMaterial({color: team});
    teamCloth.set(team, material);
  }
  return material;
}

export function buildFlag(part: FlagPart, team: number): THREE.Object3D {
  const group = new THREE.Group();
  const pole = new THREE.Mesh(blocks.drum, surfaceMaterial('wood'));
  pole.scale.set(0.09, part.height, 0.09);
  const banner = new THREE.Mesh(blocks.box, clothFor(team));
  // The game merges the art and colours this cloth by its owner.
  banner.userData['team'] = true;
  banner.scale.set(0.55, part.height * 0.55, 0.04);
  banner.position.set(0.32, part.height * 0.42, 0);
  const mark = new THREE.Mesh(blocks.box, surfaceMaterial('cloth'));
  mark.scale.set(0.3, 0.3, 0.06);
  mark.position.set(0.32, part.height * 0.72, 0);
  for (const mesh of [pole, banner, mark]) mesh.castShadow = true;
  group.add(pole, banner, mark);
  group.position.set(...part.at);
  group.rotation.y = (part.turn ?? 0) * RADIANS;
  return group;
}

/** The pack's nobori: a pole 4.66 m high with a cross-bar reaching 1.22 m
 * along its +z, cords, a flat cloth hung from the bar and a crest on the
 * cloth, all in one mesh of 752 triangles. */
const POLE = 'SM_Prop_Banner_04';
const POLE_HEIGHT = 4.66;

/**
 * Takes the cloth out of the nobori's mesh and returns it as a mesh of its
 * own, to be coloured by the owner. The cloth is the flat quad in the plane
 * x = 0 whose texels are the atlas's navy (cell 0.1..0.2 by 0.4..0.5); the
 * crest's own triangles, the pole and the cords stay as the pack made them.
 */
function takeCloth(pole: THREE.Object3D, team: number): THREE.Mesh | null {
  let cloth: THREE.Mesh | null = null;
  pole.traverse(object => {
    if (cloth || !(object instanceof THREE.Mesh)) return;
    const geometry = (object.geometry as THREE.BufferGeometry).clone();
    const index = geometry.index!;
    const position = geometry.getAttribute('position');
    const uv = geometry.getAttribute('uv');
    const rest: number[] = [];
    const quad: number[] = [];
    for (let i = 0; i < index.count; i += 3) {
      const corners = [0, 1, 2].map(k => index.getX(i + k));
      const x = corners.reduce((sum, c) => sum + position.getX(c), 0) / 3;
      const u = corners.reduce((sum, c) => sum + uv.getX(c), 0) / 3;
      const v = corners.reduce((sum, c) => sum + uv.getY(c), 0) / 3;
      const isCloth =
        Math.abs(x) < 0.01 && u >= 0.1 && u < 0.2 && v >= 0.4 && v < 0.5;
      (isCloth ? quad : rest).push(...corners);
    }
    if (quad.length === 0) return;
    const clothGeometry = geometry.clone();
    // The pack's cloth is one sided, so it would vanish from behind: add the
    // back of each triangle.
    const both = [...quad];
    for (let i = 0; i < quad.length; i += 3) {
      both.push(quad[i]!, quad[i + 2]!, quad[i + 1]!);
    }
    clothGeometry.setIndex(both);
    geometry.setIndex(rest);
    object.geometry = geometry;
    cloth = new THREE.Mesh(clothGeometry, clothFor(team));
    cloth.userData['team'] = true;
    cloth.castShadow = true;
    cloth.position.copy(object.position);
    cloth.quaternion.copy(object.quaternion);
    cloth.scale.copy(object.scale);
    object.parent?.add(cloth);
  });
  return cloth;
}

/**
 * An owner's banner: the pack's own nobori, its cloth recoloured to the
 * owner's colour (the game colours it by `team`). The pack's crest stays on
 * it. The pack's cloth is navy and fixed, so its quad is swapped for one of
 * the owner's colour in the same place and shape.
 */
async function buildPackFlag(
  library: ArtLibrary,
  part: FlagPart,
  team: number,
): Promise<THREE.Object3D> {
  const group = new THREE.Group();
  const pole = await library.piece(POLE);
  takeCloth(pole, team);
  pole.rotation.y = Math.PI / 2;
  pole.scale.setScalar(part.height / POLE_HEIGHT);
  group.add(pole);
  group.position.set(...part.at);
  group.rotation.y = (part.turn ?? 0) * RADIANS;
  return group;
}

async function build(
  library: ArtLibrary,
  part: Part,
  options: BuildOptions,
): Promise<THREE.Object3D> {
  if ('piece' in part) {
    const object = await piece(library, part, options.roof);
    if (options.painted && !part.surface) paintOver(object);
    return object;
  }
  if ('block' in part) return buildBlock(part, options.painted);
  if ('flag' in part) return buildPackFlag(library, part, options.team);
  if ('field' in part) return buildField(part);
  if ('fish' in part) {
    const fish = buildFish(part.fish);
    fish.position.set(...part.at);
    fish.rotation.order = 'YXZ';
    fish.rotation.set(
      (part.tilt?.[0] ?? 0) * RADIANS,
      (part.turn ?? 0) * RADIANS,
      (part.tilt?.[1] ?? 0) * RADIANS,
    );
    return fish;
  }
  const covered = {...part, roof: options.roof ?? part.roof};
  const roof = covered.swept
    ? buildSweptRoof(covered)
    : buildRoof(library, covered);
  roof.position.set(...part.at);
  roof.rotation.y = (part.turn ?? 0) * RADIANS;
  return roof;
}

export async function buildRecipe(
  library: ArtLibrary,
  recipe: BuildingRecipe,
  options: BuildOptions,
): Promise<THREE.Group> {
  const group = new THREE.Group();
  group.name = recipe.key;
  group.add(
    ...(await Promise.all(recipe.parts.map(p => build(library, p, options)))),
  );
  return group;
}

/**
 * Triangles; draw calls as drawn here, one a mesh and material; and how many
 * materials there are, which is the draw calls left after merging.
 */
export function countTriangles(root: THREE.Object3D): {
  triangles: number;
  meshes: number;
  materials: number;
} {
  let triangles = 0;
  let meshes = 0;
  const materials = new Set<THREE.Material>();
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const geometry = object.geometry as THREE.BufferGeometry;
    triangles +=
      (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;
    meshes += Array.isArray(object.material) ? geometry.groups.length : 1;
    for (const material of [object.material].flat()) materials.add(material);
  });
  return {triangles, meshes, materials: materials.size};
}
