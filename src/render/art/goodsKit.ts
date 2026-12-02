/**
 * Every good as one geometry, ready to be instanced: the recipes of the art
 * preview (tools/art/recipes/goods.ts), merged and set about the middle of
 * its footprint, resting on y = 0. Geometry is in tiles, as the stand-in
 * goods are (goodShapes.ts), so that goodsLayer.ts takes either.
 */
import * as THREE from 'three';
import {STANDING} from '../../../tools/art/lib/animals.ts';
import type {ArtLibrary} from '../../../tools/art/lib/artLibrary.ts';
import {buildRecipe} from '../../../tools/art/lib/assemble.ts';
import {buildHorse} from '../../../tools/art/lib/horse.ts';
import {buildMadeGood} from '../../../tools/art/lib/madeGoods.ts';
import {
  GOOD_RECIPES,
  HORSE_STACK,
  type GoodPart,
  type Stacking,
} from '../../../tools/art/recipes/goods.ts';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import {GOOD_DEFS} from '../../sim/defs/goods.ts';
import * as Good from '../../sim/ids/goodIdEnum.ts';
import type {GoodId} from '../../sim/ids/types.ts';
import type {PileSpec} from '../piles.ts';
import type {ArtAtlas} from './atlas.ts';
import {bakeGroup} from './bake.ts';

/** Room left between two things in a stack, in metres. */
const GAP = 0.04;

export interface ArtShape {
  geometry: THREE.BufferGeometry;
  /** Its height, in tiles. */
  height: number;
  /** Its long side, in tiles. */
  length: number;
}

export interface ArtGood extends ArtShape {
  /** What shows in a tub, for a good carried so. */
  tub: ArtShape | null;
  /** The degrees it slants on somebody's back, or 0 where it lies level. */
  slant: number;
  pile: PileSpec;
  triangles: number;
}

function shape(geometry: THREE.BufferGeometry): ArtShape {
  geometry.computeBoundingBox();
  const {min, max} = geometry.boundingBox!;
  const middle = new THREE.Vector3(
    (min.x + max.x) / 2,
    min.y,
    (min.z + max.z) / 2,
  );
  const k = 1 / METRES_PER_TILE;
  geometry.translate(-middle.x, -middle.y, -middle.z).scale(k, k, k);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const size = geometry.boundingBox!.getSize(new THREE.Vector3());
  return {geometry, height: size.y, length: Math.max(size.x, size.z)};
}

function artGood(
  of: ArtShape,
  tub: ArtShape | null,
  stack: Stacking,
  slant: number,
): ArtGood {
  const size = of.geometry.boundingBox!.getSize(new THREE.Vector3());
  const gap = GAP / METRES_PER_TILE;
  return {
    ...of,
    tub,
    slant,
    pile: {
      width: size.x + gap,
      depth: size.z + gap,
      step: size.y * (stack.settle ?? 1),
      abreast: stack.abreast,
      layers: stack.layers,
    },
    triangles: of.geometry.index!.count / 3,
  };
}

async function group(
  library: ArtLibrary,
  key: string,
  parts: readonly GoodPart[],
): Promise<THREE.Group> {
  const out = new THREE.Group();
  for (const part of parts) {
    if ('made' in part) {
      const made = buildMadeGood(part.made);
      made.position.set(...(part.at ?? [0, 0, 0]));
      made.rotation.y = THREE.MathUtils.degToRad(part.turn ?? 0);
      made.scale.setScalar(part.scale ?? 1);
      out.add(made);
    } else {
      out.add(
        await buildRecipe(
          library,
          {key, name: key, size: 1, tell: '', parts: [part]},
          {team: 0xffffff},
        ),
      );
    }
  }
  return out;
}

/** A group with every skinned mesh in it replaced by the plain shape it is
 * posed in. */
function frozen(root: THREE.Object3D): THREE.Group {
  root.updateMatrixWorld(true);
  const out = new THREE.Group();
  root.traverseVisible(object => {
    if (!(object instanceof THREE.SkinnedMesh)) return;
    object.skeleton.update();
    const source = object.geometry as THREE.BufferGeometry;
    const geometry = source.clone();
    geometry.deleteAttribute('skinIndex');
    geometry.deleteAttribute('skinWeight');
    const position = geometry.getAttribute('position');
    const point = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(source.getAttribute('position'), i);
      object.applyBoneTransform(i, point);
      point.applyMatrix4(object.matrixWorld);
      position.setXYZ(i, point.x, point.y, point.z);
    }
    geometry.computeVertexNormals();
    out.add(new THREE.Mesh(geometry, object.material));
  });
  return out;
}

export class GoodsKit {
  #goods: ReadonlyMap<GoodId, ArtGood>;

  private constructor(goods: ReadonlyMap<GoodId, ArtGood>) {
    this.#goods = goods;
  }

  static async make(library: ArtLibrary, atlas: ArtAtlas): Promise<GoodsKit> {
    const goods = new Map<GoodId, ArtGood>();
    const bake = async (
      key: string,
      parts: readonly GoodPart[],
    ): Promise<ArtShape> => {
      const built = await group(library, key, parts);
      await library.texturesReady();
      return shape(bakeGroup(built, atlas));
    };
    for (const def of GOOD_DEFS) {
      if (def.id === Good.horse) {
        // The animal itself, standing, without a saddle.
        const horse = await buildHorse(STANDING);
        const still = frozen(horse.object.children[0]!);
        await library.texturesReady();
        goods.set(
          def.id,
          artGood(shape(bakeGroup(still, atlas)), null, HORSE_STACK, 0),
        );
        continue;
      }
      const recipe = GOOD_RECIPES.find(r => r.key === def.key);
      if (!recipe) throw new Error(`no design for the good ${def.key}`);
      const whole = await bake(def.key, recipe.parts);
      const tub = recipe.tub ? await bake(def.key, recipe.tub) : null;
      goods.set(def.id, artGood(whole, tub, recipe.stack, recipe.slant ?? 0));
    }
    atlas.commit();
    return new GoodsKit(goods);
  }

  /** What the pack keeps (pack.ts). */
  snapshot(): {goods: ReadonlyMap<GoodId, ArtGood>} {
    return {goods: this.#goods};
  }

  static restore(snap: {goods: ReadonlyMap<GoodId, ArtGood>}): GoodsKit {
    return new GoodsKit(snap.goods);
  }

  good(id: GoodId): ArtGood {
    return this.#goods.get(id)!;
  }

  /** What each good weighs, for the report. */
  triangles(): Record<string, number> {
    return Object.fromEntries(
      GOOD_DEFS.map(d => [d.key, this.good(d.id).triangles]),
    );
  }
}
