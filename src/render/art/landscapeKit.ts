/**
 * The landscape's designs, each one geometry in metres, standing on the
 * ground at the middle of a tile: the pack's baked for artMaterial.ts, and
 * the painted trees, shrubs and ferns (paintedTrees.ts).
 */
import * as THREE from 'three';
import type {ArtLibrary} from '../../../tools/art/lib/artLibrary.ts';
import {sandBed} from '../../../tools/art/lib/sandBed.ts';
import {
  BRIDGES,
  ROCKS,
  SANDS,
  SCATTER_RECIPES,
  STUMPS,
  VENTS,
  type GroundPatch,
  type LandscapePart,
  type LandscapePiece,
  type LandscapeRecipe,
  type Mound,
  type SandBed,
} from '../../../tools/art/recipes/landscape.ts';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import type {ArtAtlas} from './atlas.ts';
import {bakeGroup} from './bake.ts';
import {makePaintedWoods, type PaintedWoods} from './paintedTrees.ts';

export interface LandscapeModel {
  geometry: THREE.BufferGeometry;
  shadow: boolean;
  /** Whether it has leaf cards, whose see-through parts must be cut out. */
  cut: boolean;
  /** Its bed is laid onto the ground under each vertex: it needs the
   * material that fits (artMaterial.ts). */
  draped: boolean;
  /** It tilts with the ground it lies on, as a patch of sand does. */
  flat: boolean;
  triangles: number;
  /** The material it takes: the pack's from the atlas, or a painting. */
  paint: 'atlas' | 'leaves' | 'frond';
  /** A plainer shape that casts its shadow for it. */
  caster: THREE.BufferGeometry | undefined;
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
  const around = 48;
  const positions: number[] = [0, 0, 0];
  for (let i = 0; i < around; i++) {
    const angle = (i / around) * Math.PI * 2;
    // Fixed unevenness, big bays and bites with small ones on them: no ring.
    const reach =
      radius *
      (1 +
        0.2 * Math.sin(angle * 2 + seed) +
        0.16 * Math.sin(angle * 3 - seed * 1.7) +
        0.1 * Math.sin(angle * 5 + seed * 2.3) +
        0.06 * Math.sin(angle * 9 - seed));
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

function bed({radius, seed, kind}: SandBed): THREE.Mesh {
  const material = new THREE.MeshLambertMaterial({vertexColors: true});
  return new THREE.Mesh(sandBed({bed: 'sand', kind, radius, seed}), material);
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
  if ('bed' in part) return bed(part);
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

/** A painted shape, one unit high or across, as a design in metres. */
function painted(
  geometry: THREE.BufferGeometry,
  paint: 'leaves' | 'frond',
): LandscapeModel {
  const caster = geometry.userData['shadow'] as
    | THREE.BufferGeometry
    | undefined;
  for (const g of [geometry, caster]) {
    g?.scale(METRES_PER_TILE, METRES_PER_TILE, METRES_PER_TILE);
  }
  return {
    geometry,
    shadow: caster !== undefined,
    cut: true,
    draped: false,
    flat: paint === 'frond',
    paint,
    caster,
    triangles:
      (geometry.index?.count ?? geometry.getAttribute('position').count) / 3,
  };
}

export class LandscapeKit {
  /** The two paintings the layer's materials read. */
  readonly woods: Pick<PaintedWoods, 'sheet' | 'frond'>;
  #models = new Map<string, LandscapeModel>();

  private constructor(woods: Pick<PaintedWoods, 'sheet' | 'frond'>) {
    this.woods = woods;
  }

  /** What the pack keeps (pack.ts). */
  snapshot(): {
    models: ReadonlyMap<string, LandscapeModel>;
    sheet: THREE.Texture;
    frond: THREE.Texture;
  } {
    return {models: this.#models, ...this.woods};
  }

  static restore(snap: ReturnType<LandscapeKit['snapshot']>): LandscapeKit {
    const kit = new LandscapeKit({sheet: snap.sheet, frond: snap.frond});
    kit.#models = new Map(snap.models);
    return kit;
  }

  static async make(
    library: ArtLibrary,
    atlas: ArtAtlas,
  ): Promise<LandscapeKit> {
    const woods = makePaintedWoods();
    const kit = new LandscapeKit(woods);
    const recipes: (readonly [LandscapeRecipe, boolean])[] = [
      ...[...STUMPS, ...ROCKS].map(r => [r, false] as const),
      ...VENTS.map(r => [r, true] as const),
      ...SANDS.map(r => [r, false] as const),
      ...SCATTER_RECIPES.map(r => [r, r.key === 'lilypads'] as const),
      ...BRIDGES.map(r => [r, false] as const),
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
      // A bed is one sheet of its own, with the fade its material reads
      // (`softened`): it is not baked with other pieces.
      const geometry = recipe.draped
        ? (group.children[0] as THREE.Mesh).geometry
        : bakeGroup(group, atlas);
      if (recipe.draped) geometry.computeBoundingSphere();
      kit.#models.set(recipe.key, {
        geometry,
        shadow: recipe.shadow,
        cut: hasHoles(group),
        draped: recipe.draped === true,
        flat,
        paint: 'atlas',
        caster: undefined,
        triangles: geometry.index!.count / 3,
      });
    }
    const {trees, shrubs, fern} = woods;
    for (const [i, geometry] of trees.entries()) {
      kit.#models.set(`wood${i}`, painted(geometry, 'leaves'));
    }
    for (const [i, geometry] of shrubs.entries()) {
      kit.#models.set(`shrub${i}`, painted(geometry, 'leaves'));
    }
    kit.#models.set('fern', painted(fern, 'frond'));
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
