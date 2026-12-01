/**
 * The landscape's designs, each baked into one geometry for artMaterial.ts,
 * in metres, standing on the ground at the middle of a tile.
 */
import * as THREE from 'three';
import type {ArtLibrary} from '../../../tools/art/lib/artLibrary.ts';
import {
  BROADLEAVES,
  CEDARS,
  ROCKS,
  SANDS,
  SAPLING,
  SCATTER_RECIPES,
  STUMP,
  VENTS,
  type GroundPatch,
  type LandscapePart,
  type LandscapePiece,
  type LandscapeRecipe,
  type Mound,
} from '../../../tools/art/recipes/landscape.ts';
import type {ArtAtlas} from './atlas.ts';
import {bakeGroup} from './bake.ts';

export interface LandscapeModel {
  geometry: THREE.BufferGeometry;
  shadow: boolean;
  /** Whether it has leaf cards, whose see-through parts must be cut out. */
  cut: boolean;
  /** It tilts with the ground it lies on, as a patch of sand does. */
  flat: boolean;
  triangles: number;
}

const flatColours = new Map<number, THREE.Material>();

function plain(colour: number): THREE.Material {
  let material = flatColours.get(colour);
  if (!material) {
    material = new THREE.MeshLambertMaterial({
      color: colour,
      flatShading: true,
    });
    flatColours.set(colour, material);
  }
  return material;
}

/** A ragged disc lying flat, facing up. */
function patch({
  patch: colour,
  radius,
  lift,
  at,
  seed,
}: GroundPatch): THREE.Mesh {
  const around = 32;
  const positions: number[] = [0, 0, 0];
  for (let i = 0; i < around; i++) {
    const angle = (i / around) * Math.PI * 2;
    // Fixed unevenness: two waves that never line up.
    const reach =
      radius *
      (1 +
        0.12 * Math.sin(angle * 3 + seed) +
        0.07 * Math.sin(angle * 5 - seed));
    positions.push(Math.cos(angle) * reach, 0, -Math.sin(angle) * reach);
  }
  const index: number[] = [];
  for (let i = 0; i < around; i++) {
    index.push(0, 1 + i, 1 + ((i + 1) % around));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, plain(colour));
  mesh.position.set(at?.[0] ?? 0, lift, at?.[1] ?? 0);
  return mesh;
}

function mound({mound: colour, radius, height, at}: Mound): THREE.Mesh {
  const geometry = new THREE.ConeGeometry(radius, height, 8, 2).translate(
    0,
    height / 2,
    0,
  );
  // Rounded off: the middle ring stands out past a straight side.
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    if (Math.abs(position.getY(i) - height / 2) < 1e-4) {
      position.setXYZ(
        i,
        position.getX(i) * 1.35,
        height * 0.6,
        position.getZ(i) * 1.35,
      );
    }
  }
  const mesh = new THREE.Mesh(geometry, plain(colour));
  mesh.position.set(at[0], 0, at[1]);
  return mesh;
}

async function piece(
  library: ArtLibrary,
  part: LandscapePiece,
): Promise<THREE.Object3D> {
  const object = await library.piece(part.piece);
  if (part.colour !== undefined) {
    const material = plain(part.colour);
    object.traverse(child => {
      if (child instanceof THREE.Mesh) child.material = material;
    });
  }
  const holder = new THREE.Group();
  holder.add(object);
  holder.position.set(...(part.at ?? [0, 0, 0]));
  holder.rotation.y = THREE.MathUtils.degToRad(part.turn ?? 0);
  if (typeof part.scale === 'number') holder.scale.setScalar(part.scale);
  else holder.scale.set(...part.scale);
  return holder;
}

async function build(
  library: ArtLibrary,
  part: LandscapePart,
): Promise<THREE.Object3D> {
  if ('piece' in part) return piece(library, part);
  return 'patch' in part ? patch(part) : mound(part);
}

/** Whether any material of a group is cut out. */
function hasHoles(root: THREE.Object3D): boolean {
  let holes = false;
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    for (const material of [object.material].flat()) {
      holes ||= material.alphaTest > 0;
    }
  });
  return holes;
}

export class LandscapeKit {
  #models = new Map<string, LandscapeModel>();

  static async make(
    library: ArtLibrary,
    atlas: ArtAtlas,
  ): Promise<LandscapeKit> {
    const kit = new LandscapeKit();
    const recipes: (readonly [LandscapeRecipe, boolean])[] = [
      ...[...CEDARS, ...BROADLEAVES, SAPLING, STUMP, ...ROCKS].map(
        r => [r, false] as const,
      ),
      ...[...VENTS, ...SANDS].map(r => [r, true] as const),
      ...SCATTER_RECIPES.map(r => [r, r.key === 'lilypads'] as const),
    ];
    const groups = await Promise.all(
      recipes.map(async ([recipe, flat]) => {
        const group = new THREE.Group();
        group.add(
          ...(await Promise.all(recipe.parts.map(p => build(library, p)))),
        );
        return {recipe, flat, group};
      }),
    );
    await library.texturesReady();
    for (const {recipe, flat, group} of groups) {
      const geometry = bakeGroup(group, atlas);
      kit.#models.set(recipe.key, {
        geometry,
        shadow: recipe.shadow,
        cut: hasHoles(group),
        flat,
        triangles: geometry.index!.count / 3,
      });
    }
    atlas.commit();
    return kit;
  }

  keys(): string[] {
    return [...this.#models.keys()];
  }

  model(key: string): LandscapeModel {
    const model = this.#models.get(key);
    if (!model) throw new Error(`no landscape design called ${key}`);
    return model;
  }
}
