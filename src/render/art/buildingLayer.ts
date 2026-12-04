/**
 * The buildings drawn with their art: one instanced mesh for each model in
 * view, refilled each frame, so that a town costs about as many draw calls as
 * it has kinds of building. A site is the exception: its building is cut off
 * at the height the work has reached, which takes a material of its own.
 */
import * as THREE from 'three';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import {fogged, type Fog} from '../fog.ts';
import {Instances} from '../instances.ts';
import {artDepthMaterial, artMaterial} from './artMaterial.ts';
import type {ArtAtlas} from './atlas.ts';
import {opened} from './bake.ts';
import type {ArtModel, BuildingKit} from './buildingKit.ts';
import {PaddyWater} from './paddyWater.ts';
import {snowyRoofs} from './seasonShader.ts';

const WHITE = new THREE.Color(0xffffff);

export interface GhostLook {
  model: ArtModel;
  x: number;
  y: number;
  z: number;
  turn: number;
  colour: number;
  /** What stands with it, each already in its place: a fishery's jetty. */
  pieces?: readonly {model: ArtModel; matrix: THREE.Matrix4}[];
}

/** A building going up. */
interface Rising {
  /** The finished building's, which `mesh` draws opened (bake.ts). */
  of: THREE.BufferGeometry;
  mesh: Instances;
  material: THREE.Material;
  /** Everything above this plane is not built yet. */
  top: THREE.Plane;
  used: boolean;
}

export class BuildingLayer {
  readonly group = new THREE.Group();
  readonly kit: BuildingKit;
  /** The paddies' water, which their models leave out. */
  readonly water: PaddyWater;
  #atlas: ArtAtlas;
  #fog: Fog;
  /** For the few designs with holes in them, and their shadows. */
  #material: THREE.Material;
  #depth: THREE.Material;
  /** For all the rest. */
  #solid: THREE.Material;
  #pools = new Map<THREE.BufferGeometry, Instances>();
  #rising = new Map<number | string, Rising>();
  /** Each model that has gone up, as both sides of it are drawn. */
  #open = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  #ghostMaterial: THREE.MeshLambertMaterial;
  #ghost: THREE.Mesh;
  /** The ghost's pieces, in meshes kept for the next. */
  #ghostPieces = new THREE.Group();

  constructor(kit: BuildingKit, atlas: ArtAtlas, fog: Fog) {
    this.kit = kit;
    this.#atlas = atlas;
    this.#fog = fog;
    const roofed = (
      m: THREE.MeshLambertMaterial,
    ): THREE.MeshLambertMaterial => {
      snowyRoofs(m);
      return m;
    };
    this.#material = fogged(roofed(artMaterial(atlas, {}, true, true)), fog);
    this.#depth = artDepthMaterial(atlas, true);
    this.#solid = fogged(roofed(artMaterial(atlas, {}, false, true)), fog);
    this.#ghostMaterial = artMaterial(atlas, {
      transparent: true,
      opacity: 0.6,
      alphaTest: 0.2,
      depthWrite: false,
    });
    this.#ghost = new THREE.Mesh(kit.stake(1).geometry, this.#ghostMaterial);
    this.#ghost.visible = false;
    this.water = new PaddyWater(fog);
    this.group.add(this.#ghost, this.#ghostPieces, this.water.group);
    // One of each material in the scene from the start, so that all can be
    // compiled before the layer is shown.
    for (const side of [1, 2, 3]) this.#pool(kit.stake(side).geometry);
  }

  /** The matrix that stands a model, in metres, at a place in tiles. */
  placing(x: number, y: number, z: number, turn: number): THREE.Matrix4 {
    return new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, turn),
      new THREE.Vector3().setScalar(1 / METRES_PER_TILE),
    );
  }

  /** The building about to be placed, see-through and in the answer's
   * colour; hidden with none. */
  showGhost(ghost: GhostLook | null): void {
    this.#ghost.visible = ghost !== null;
    this.#ghostPieces.visible = ghost !== null;
    if (!ghost) return;
    this.#showGhostPieces(ghost.pieces ?? []);
    this.#ghost.geometry = ghost.model.geometry;
    this.placing(ghost.x, ghost.y, ghost.z, ghost.turn).decompose(
      this.#ghost.position,
      this.#ghost.quaternion,
      this.#ghost.scale,
    );
    this.#ghostMaterial.color.set(ghost.colour).lerp(WHITE, 0.35);
  }

  #showGhostPieces(pieces: NonNullable<GhostLook['pieces']>): void {
    const meshes = this.#ghostPieces.children as THREE.Mesh[];
    pieces.forEach(({model, matrix}, i) => {
      let mesh = meshes[i];
      if (!mesh) {
        mesh = new THREE.Mesh(model.geometry, this.#ghostMaterial);
        mesh.matrixAutoUpdate = false;
        this.#ghostPieces.add(mesh);
      }
      mesh.geometry = model.geometry;
      mesh.matrix.copy(matrix);
      mesh.matrixWorldNeedsUpdate = true;
      mesh.visible = true;
    });
    for (let i = pieces.length; i < meshes.length; i++) {
      meshes[i]!.visible = false;
    }
  }

  begin(): void {
    this.water.begin();
    for (const pool of this.#pools.values()) pool.begin();
    for (const rising of this.#rising.values()) rising.used = false;
  }

  add(model: ArtModel, matrix: THREE.Matrix4, tint: THREE.Color): void {
    this.#pool(model.geometry).add(matrix, tint);
  }

  /** One going up, drawn as far as `height` (world y). `id` names what is
   * cut: a building, or its scaffold. */
  addRising(
    id: number | string,
    model: ArtModel,
    matrix: THREE.Matrix4,
    tint: THREE.Color,
    height: number,
  ): void {
    let rising = this.#rising.get(id);
    if (rising?.of !== model.geometry) {
      if (rising) this.#drop(id, rising);
      const top = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
      // Both sides, and in the shadow too: the cut opens the shell, and
      // through it show the backs of walls, which a finished building hides.
      const raw = artMaterial(
        this.#atlas,
        {
          clippingPlanes: [top],
          clipShadows: true,
          side: THREE.DoubleSide,
          shadowSide: THREE.DoubleSide,
        },
        true,
        true,
      );
      snowyRoofs(raw);
      const material = fogged(raw, this.#fog);
      let open = this.#open.get(model.geometry);
      if (!open) {
        open = opened(model.geometry);
        this.#open.set(model.geometry, open);
      }
      const mesh = new Instances(open, material, {
        capacity: 1,
        colours: true,
        depth: this.#depth,
      });
      this.group.add(mesh.object);
      rising = {of: model.geometry, mesh, material, top, used: false};
      this.#rising.set(id, rising);
    }
    rising.used = true;
    rising.top.constant = height;
    rising.mesh.begin();
    rising.mesh.add(matrix, tint);
    rising.mesh.end();
  }

  end(): void {
    this.water.end();
    for (const pool of this.#pools.values()) pool.end();
    for (const [id, rising] of this.#rising) {
      if (!rising.used) this.#drop(id, rising);
    }
  }

  /** The kit's geometry is shared with every view: only this view's copy of
   * it on the graphics chip goes. */
  dispose(): void {
    for (const [id, rising] of this.#rising) this.#drop(id, rising);
    for (const pool of this.#pools.values()) pool.dispose();
    this.#pools.clear();
    for (const open of this.#open.values()) open.dispose();
    this.#open.clear();
    this.water.dispose();
    this.#material.dispose();
    this.#solid.dispose();
    this.#ghostMaterial.dispose();
    this.#depth.dispose();
  }

  #drop(id: number | string, rising: Rising): void {
    this.group.remove(rising.mesh.object);
    rising.mesh.release();
    rising.material.dispose();
    this.#rising.delete(id);
  }

  #pool(geometry: THREE.BufferGeometry): Instances {
    let pool = this.#pools.get(geometry);
    if (!pool) {
      const cut = this.#atlas.needsCut(geometry);
      pool = new Instances(geometry, cut ? this.#material : this.#solid, {
        capacity: 4,
        colours: true,
        depth: cut ? this.#depth : undefined,
      });
      this.#pools.set(geometry, pool);
      this.group.add(pool.object);
    }
    return pool;
  }
}
