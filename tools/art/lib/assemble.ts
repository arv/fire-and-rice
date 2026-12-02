/** Turns a building recipe into a three.js group, in metres. */
import * as THREE from 'three';
import {SEAT_COLOURS} from '../../../src/shared/seatColours.ts';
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

/**
 * A box of cloth on a pole, for what is drawn by the hundred (a soldier's back
 * banner). `crest` leaves off the square mark: the caller lays a crest
 * (`crestMon`) on the cloth instead.
 */
export function buildFlag(
  part: FlagPart,
  team: number,
  crest = false,
): THREE.Object3D {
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
  group.add(pole, banner);
  if (!crest) group.add(mark);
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
 * Drops the pack's cloth from the nobori's mesh: the flat quad and the crest
 * panel in the plane x = 0 whose texels are the atlas's navy (u under 0.2, v
 * from 0.3 to 0.5). They sit offset from each other and read as a broken flag
 * from the game camera, and the navy cannot take the owner's colour. The pole,
 * cross-bar and cords stay as the pack made them.
 */
function dropCloth(pole: THREE.Object3D): void {
  pole.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const geometry = (object.geometry as THREE.BufferGeometry).clone();
    const index = geometry.index!;
    const position = geometry.getAttribute('position');
    const uv = geometry.getAttribute('uv');
    const rest: number[] = [];
    for (let i = 0; i < index.count; i += 3) {
      const corners = [0, 1, 2].map(k => index.getX(i + k));
      const x = corners.reduce((sum, c) => sum + position.getX(c), 0) / 3;
      const u = corners.reduce((sum, c) => sum + uv.getX(c), 0) / 3;
      const v = corners.reduce((sum, c) => sum + uv.getY(c), 0) / 3;
      const cloth = Math.abs(x) < 0.01 && u < 0.2 && v >= 0.3 && v < 0.5;
      if (!cloth) rest.push(...corners);
    }
    geometry.setIndex(rest);
    object.geometry = geometry;
  });
}

/** The four crests' sheet, cut once from the pack's atlas by
 * tools/art/cutCrests.py and kept in the private art folder: seat 0's is the
 * first cell, then right, then down. */
const CRESTS = 'Serf_Crests_01.png';

/** The geometry of a quad that shows one cell of the sheet, by seat. */
const crestGeometries = new Map<number, THREE.PlaneGeometry>();

function crestGeometry(seat: number): THREE.PlaneGeometry {
  let geometry = crestGeometries.get(seat);
  if (!geometry) {
    geometry = new THREE.PlaneGeometry(1, 1);
    const uv = geometry.getAttribute('uv');
    // The sheet's rows run down, and a quad's v runs up.
    const [du, dv] = [(seat % 2) * 0.5, Math.floor(seat / 2) * 0.5];
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, du + uv.getX(i) * 0.5, dv + (1 - uv.getY(i)) * 0.5);
    }
    crestGeometries.set(seat, geometry);
  }
  return geometry;
}

const crestMaterials = new WeakMap<THREE.Texture, THREE.Material>();

/**
 * A crest, size metres across, as a quad on each face of a cloth, to be put
 * where the cloth is. The preview shows the crest of the seat whose colour
 * `team` is; the game draws the first cell and the shader moves it to the
 * owner's seat (artMaterial.ts).
 */
export async function crestMon(
  library: ArtLibrary,
  team: number,
  size: number,
): Promise<THREE.Group> {
  const texture = library.texture(CRESTS);
  await library.texturesReady();
  let material = crestMaterials.get(texture);
  if (!material) {
    material = new THREE.MeshLambertMaterial({
      map: texture,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    });
    crestMaterials.set(texture, material);
  }
  const seat = Math.max(0, SEAT_COLOURS.indexOf(team));
  const front = new THREE.Mesh(crestGeometry(seat), material);
  front.userData['crest'] = true;
  front.scale.set(size, size, 1);
  front.position.z = 0.025;
  const back = front.clone();
  back.position.z = -0.025;
  const group = new THREE.Group();
  group.add(front, back);
  return group;
}

/**
 * An owner's banner: the pack's own nobori pole, cross-bar and cords, with a
 * plain whole cloth of the owner's colour hung from the bar (the game colours
 * it by `team`) edged with thin cream bands, with the pack's crest on it.
 */
async function buildPackFlag(
  library: ArtLibrary,
  part: FlagPart,
  team: number,
): Promise<THREE.Object3D> {
  const group = new THREE.Group();
  const scale = part.height / POLE_HEIGHT;
  const pole = await library.piece(POLE);
  dropCloth(pole);
  pole.rotation.y = Math.PI / 2;
  pole.scale.setScalar(scale);
  // The cloth hangs from just under the bar, almost as wide as it is long,
  // and a little over half the pole's height.
  const length = part.height * 0.56;
  const top = part.height - 0.3 * scale;
  const cloth = new THREE.Mesh(blocks.box, clothFor(team));
  cloth.userData['team'] = true;
  cloth.scale.set(1.0 * scale, length, 0.03);
  cloth.position.set(0.62 * scale, top - length, 0);
  // A thin cream band along the top and the foot, as the pack's own cloths
  // are edged, in place of a crest.
  const bands = [top - 0.1 * scale, top - length + 0.02 * scale].map(y => {
    const band = new THREE.Mesh(blocks.box, surfaceMaterial('cloth'));
    band.scale.set(1.0 * scale, 0.08 * scale, 0.04);
    band.position.set(0.62 * scale, y, 0);
    band.castShadow = true;
    return band;
  });
  cloth.castShadow = true;
  group.add(pole, cloth, ...bands);
  const mon = await crestMon(library, team, 0.74 * scale);
  mon.position.set(0.62 * scale, top - length * 0.27, 0);
  group.add(mon);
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
