/**
 * Every building design as one geometry, ready to be instanced: the recipes
 * of the art preview (tools/art), merged. Geometry is in metres about the
 * middle of the footprint with the door to the south; the view scales it by
 * one over METRES_PER_TILE.
 */
import * as THREE from 'three';
import {
  jettyDeck,
  jettyPile,
} from '../../../tools/art/designs/buildings/fishery.ts';
import {
  PIER_DECK_KINDS,
  pierDeck,
  pierPost,
  pierShaft,
} from '../../../tools/art/designs/buildings/harbour.ts';
import {
  PADDY_EXTRAS,
  PADDY_WORK,
  paddyAt,
} from '../../../tools/art/designs/buildings/ricePaddy.ts';
import type {PaddyStage} from '../../../tools/art/designs/buildings/ricePaddy.ts';
import type {ArtLibrary} from '../../../tools/art/lib/artLibrary.ts';
import {buildRecipe} from '../../../tools/art/lib/assemble.ts';
import {BUILDING_RECIPES} from '../../../tools/art/recipes/buildings.ts';
import {block, flag} from '../../../tools/art/recipes/kit.ts';
import {
  METRES_PER_TILE,
  type BuildingRecipe,
  type Part,
  type WorkPlace,
} from '../../../tools/art/recipes/types.ts';
import {BUILDING_DEFS} from '../../sim/defs/buildings.ts';
import * as B from '../../sim/ids/buildingTypeIdEnum.ts';
import type {BuildingTypeId, UpgradeId} from '../../sim/ids/types.ts';
import * as Upgrade from '../../sim/ids/upgradeIdEnum.ts';
import type {WorkMark} from '../postSpot.ts';
import type {ArtAtlas} from './atlas.ts';
import {bakeGroup} from './bake.ts';
import type {Hearth} from './forgeFire.ts';
import {heightsOf} from './massing.ts';
import {scaffoldParts} from './scaffold.ts';

export interface ArtModel {
  /** In metres. */
  geometry: THREE.BufferGeometry;
  /** The model's top, in tiles above its floor. */
  height: number;
  /** Where smoke leaves it while it works, in tiles about the middle. */
  chimney: {x: number; y: number; z: number} | null;
  /** The fire in its hearth, in tiles about the middle (forgeFire.ts). */
  hearth?: Hearth | null;
  /** The round of places its worker works at (postSpot.ts). */
  post?: readonly WorkMark[] | null;
  /** Where those at its bows stand (lookouts.ts). */
  lookouts?: readonly WorkMark[] | null;
  /** The way up to them: its foot and its top (climbs.ts). */
  ladder?: readonly [WorkMark, WorkMark] | null;
  triangles: number;
}

/** Heights of a banner by footprint side, in metres. */
const BANNER_HEIGHT = [0, 2.6, 3.4, 4.2];
/** How deep the footing goes under the floor, for ground that falls away. */
const FOOTING = 2.4;

/** The owner's banner near the front left corner, for a design that flies
 * none: every building says whose it is. */
function ownBanner(side: number): Part {
  const edge = (side * METRES_PER_TILE) / 2 - 0.3;
  return flag(-edge, edge, BANNER_HEIGHT[side]!);
}

/** Where the ground falls away: a skirt of dark earth under the walls whose
 * bottom the shader brings down to the ground, wherever that is, so that a
 * slope shows a bank of the ground's own colour, not a block. It begins
 * deeper than any art goes (artMaterial.ts reads that depth). */
function footing(side: number): Part[] {
  const wide = side * METRES_PER_TILE - 0.6;
  return [
    block('skirt', 'earth', [0, -FOOTING - 0.02, 0], [wide, FOOTING, wide]),
  ];
}

/** What marks a site before anything stands on it: the owner's banner,
 * staked in the ground as it is. There is no pad of earth under a site; the
 * ground's own paint shows the place trodden. */
function stakeParts(side: number): Part[] {
  return [ownBanner(side)];
}

/** A paddy asked for with no look, as the ghost of one being placed is: one
 * field full grown, its leaves closed over the water the ghost does not
 * draw. The design's own parts are the art preview's show of several seasons
 * at once, on the preview's flat water, and are not for the game. */
const PLACED: PaddyStage = {field: 'green', grown: 1, standing: 1};

/** What a paddy can have on top of its stage. */
const EXTRAS = ['weir', 'ash', 'surveyed'] as const;

/** What a paddy's upgrade adds, and what stands on the field while it goes
 * in, by the names their models are kept under. */
const PADDY_UPGRADES: ReadonlyMap<
  UpgradeId,
  {adds: (typeof EXTRAS)[number]; work?: keyof typeof PADDY_WORK}
> = new Map([
  [Upgrade.irrigationWeir, {adds: 'weir', work: 'weir'}],
  [Upgrade.fertilising, {adds: 'ash'}],
]);

/** A field taking in an upgrade: the work about it, if any, and what the
 * upgrade adds, which rises as it is built. */
export interface FieldUpgrade {
  work: ArtModel | undefined;
  adds: ArtModel;
}

/** Baked geometries in one. Their numbers may be kept in different types
 * (pack.ts), so all become plain floats. */
export function joinGeometries(
  parts: readonly THREE.BufferGeometry[],
): THREE.BufferGeometry {
  const joined = new THREE.BufferGeometry();
  const count = (g: THREE.BufferGeometry): number =>
    g.getAttribute('position').count;
  const total = parts.reduce((sum, g) => sum + count(g), 0);
  for (const name of Object.keys(parts[0]!.attributes)) {
    const size = parts[0]!.getAttribute(name).itemSize;
    const values = new Float32Array(total * size);
    let at = 0;
    for (const part of parts) {
      const attribute = part.getAttribute(name);
      for (let v = 0; v < attribute.count; v++) {
        for (let k = 0; k < size; k++) {
          values[at++] = attribute.getComponent(v, k);
        }
      }
    }
    joined.setAttribute(name, new THREE.BufferAttribute(values, size));
  }
  const index: number[] = [];
  let base = 0;
  for (const part of parts) {
    for (const i of part.index!.array) index.push(base + i);
    base += count(part);
  }
  joined.setIndex(index);
  joined.computeBoundingBox();
  joined.computeBoundingSphere();
  return joined;
}

/** Paddy looks that come to the same geometry share a name. */
function paddyKey(look: PaddyStage): string {
  const {field, grown, standing} = look;
  const quarter = (n: number): number => Math.round(n * 4) / 4;
  const extras = EXTRAS.filter(k => look[k]).join('+');
  const stage =
    field === 'water' || field === 'frozen' || field === 'stubble'
      ? field
      : [field, field === 'green' ? quarter(grown) : 1, quarter(standing)].join(
          ':',
        );
  return extras ? `${stage}:${extras}` : stage;
}

/** What a model is baked from: as much of a recipe as that takes, which a
 * thing that is no building (a stake, a scaffold, a pier's deck) has too. */
type Design = Pick<
  BuildingRecipe,
  'key' | 'size' | 'parts' | 'smoke' | 'post' | 'lookouts' | 'ladder'
>;

/** What the pack keeps of a BuildingKit (pack.ts). */
export interface BuildingSnapshot {
  models: ReadonlyMap<string, ArtModel>;
  stakes: ArtModel[];
  jetty: {deck: ArtModel; pile: ArtModel};
  pier: {decks: ArtModel[]; post: ArtModel; shaft: ArtModel};
}

export class BuildingKit {
  /** The pieces, which a kit made from a pack fetches only if a paddy look
   * not in it is asked for. */
  /** Null in a production build, which has no pieces. */
  #library: Promise<ArtLibrary> | null;
  #atlas: ArtAtlas;
  #recipes = new Map<BuildingTypeId, BuildingRecipe>();
  #models: Map<string, ArtModel> = new Map<string, ArtModel>();
  #stakes: ArtModel[] = [];
  #jetty: {deck: ArtModel; pile: ArtModel} | null = null;
  #pier: {decks: ArtModel[]; post: ArtModel; shaft: ArtModel} | null = null;
  /** Paddy looks being made. */
  #making = new Set<string>();
  /** Rises when a model asked for earlier has been made. */
  revision = 0;

  private constructor(library: Promise<ArtLibrary> | null, atlas: ArtAtlas) {
    this.#library = library;
    this.#atlas = atlas;
  }

  snapshot(): BuildingSnapshot {
    return {
      models: this.#models,
      stakes: this.#stakes,
      jetty: this.#jetty!,
      pier: this.#pier!,
    };
  }

  /** Whether the model kept under `name` is here. */
  has(name: string): boolean {
    return this.#models.has(name);
  }

  /** Models that came after the kit did (artSplit.ts). */
  add(models: ReadonlyMap<string, ArtModel>): void {
    for (const [name, model] of models) this.#models.set(name, model);
  }

  /** A kit as it was when snapshotted. */
  static restore(
    snap: BuildingSnapshot,
    library: Promise<ArtLibrary> | null,
    atlas: ArtAtlas,
  ): BuildingKit {
    const kit = new BuildingKit(library, atlas);
    for (const def of BUILDING_DEFS) {
      const recipe = BUILDING_RECIPES.find(r => r.key === def.key);
      if (!recipe) throw new Error(`no design for ${def.key}`);
      kit.#recipes.set(def.id, recipe);
    }
    kit.#models = new Map(snap.models);
    kit.#stakes = snap.stakes;
    kit.#jetty = snap.jetty;
    kit.#pier = snap.pier;
    return kit;
  }

  /** Every building, and the paddy at each stage of a full crop. */
  static async make(
    library: ArtLibrary,
    atlas: ArtAtlas,
  ): Promise<BuildingKit> {
    const kit = new BuildingKit(Promise.resolve(library), atlas);
    for (const def of BUILDING_DEFS) {
      const recipe = BUILDING_RECIPES.find(r => r.key === def.key);
      if (!recipe) throw new Error(`no design for ${def.key}`);
      kit.#recipes.set(def.id, recipe);
    }
    const built = await kit.#build(
      BUILDING_DEFS.map(def => kit.#recipes.get(def.id)!),
    );
    for (const [i, def] of BUILDING_DEFS.entries()) {
      kit.#models.set(String(def.id), built[i]!);
    }
    await kit.#paddies(
      (
        [
          ['water', 0],
          ['seedlings', 0],
          ['green', 0.25],
          ['green', 0.5],
          ['green', 0.75],
          ['green', 1],
          ['ripe', 1],
          ['stubble', 0],
          ['frozen', 0],
        ] as const
      ).map(([field, grown]) => ({field, grown, standing: 1})),
    );
    for (const extra of EXTRAS) {
      kit.#models.set(
        `paddy+${extra}`,
        await kit.#parts(`paddy+${extra}`, 2, PADDY_EXTRAS[extra]()),
      );
    }
    for (const [name, parts] of Object.entries(PADDY_WORK)) {
      kit.#models.set(
        `paddy~${name}`,
        await kit.#parts(`paddy~${name}`, 2, parts()),
      );
    }
    for (const side of [1, 2, 3]) {
      kit.#stakes[side] = await kit.#parts(
        `stake${side}`,
        side,
        stakeParts(side),
      );
    }
    // How each goes up: a field is dug stage by stage, and all else rises
    // inside a scaffold fitted to it.
    for (const def of BUILDING_DEFS) {
      const recipe = kit.#recipes.get(def.id)!;
      if (isField(recipe)) {
        if (!recipe.dug?.length) {
          throw new Error(`${def.key} is a field with no stages of digging`);
        }
        const stages = await kit.#build(
          recipe.dug.map(parts => ({...recipe, parts})),
        );
        for (const [stage, model] of stages.entries()) {
          kit.#models.set(dugName(def.id, stage), model);
        }
        continue;
      }
      const half = (recipe.size * METRES_PER_TILE) / 2;
      const built = kit.#models.get(String(def.id))!;
      kit.#models.set(
        scaffoldName(def.id),
        await kit.#parts(
          scaffoldName(def.id),
          recipe.size,
          scaffoldParts(heightsOf(built.geometry, half), half, def.id + 1),
        ),
      );
    }
    kit.#jetty = {
      deck: await kit.#parts('jettyDeck', 1, jettyDeck()),
      pile: await kit.#parts('jettyPile', 1, jettyPile()),
    };
    kit.#pier = {
      decks: await kit.#bake(
        Array.from({length: PIER_DECK_KINDS}, (_, kind) => ({
          key: `pierDeck${kind}`,
          size: 1,
          parts: pierDeck(kind),
        })),
      ),
      post: await kit.#parts('pierPost', 1, pierPost()),
      shaft: await kit.#parts('pierShaft', 1, pierShaft()),
    };
    atlas.commit();
    return kit;
  }

  /** A building as built. A paddy look not made yet is started, and a full
   * field of its kind stands in until it is (`revision` then rises). */
  model(type: BuildingTypeId, look?: PaddyStage): ArtModel {
    if (type !== B.ricePaddy) return this.#models.get(String(type))!;
    const paddy = look ?? PLACED;
    const key = `paddy:${paddyKey(paddy)}`;
    const made = this.#models.get(key);
    if (made) return made;
    if (!this.#library) {
      const joined = this.#joined(paddy);
      if (joined) {
        this.#models.set(key, joined);
        return joined;
      }
    } else if (!this.#making.has(key)) {
      void this.#paddies([paddy]);
    }
    return (
      this.#models.get(
        `paddy:${paddyKey({field: paddy.field, grown: paddy.grown, standing: 1})}`,
      ) ?? this.#models.get(String(type))!
    );
  }

  /** The owner's banner on a site. */
  stake(side: number): ArtModel {
    return this.#stakes[side]!;
  }

  /** Whether a building is a field: laid on the ground as it lies, and dug,
   * not raised. */
  isField(type: BuildingTypeId): boolean {
    return isField(this.#recipes.get(type)!);
  }

  /** Round a building going up, or taking in an upgrade, fitted to it. A
   * field has none. */
  scaffold(type: BuildingTypeId): ArtModel | undefined {
    return this.#models.get(scaffoldName(type));
  }

  /** What a field shows while it takes in an upgrade, which a building
   * shows in its scaffold; undefined if it shows nothing. */
  fieldUpgrade(
    type: BuildingTypeId,
    upgrade: UpgradeId,
  ): FieldUpgrade | undefined {
    const look = type === B.ricePaddy ? PADDY_UPGRADES.get(upgrade) : undefined;
    const adds = look && this.#models.get(`paddy+${look.adds}`);
    if (!look || !adds) return undefined;
    const work = look.work && this.#models.get(`paddy~${look.work}`);
    return {work, adds};
  }

  /** Which stage of digging a field shows when this much of it is built. */
  dugStage(type: BuildingTypeId, build01: number): number {
    const stages = this.#recipes.get(type)!.dug?.length ?? 1;
    return Math.min(stages - 1, Math.max(0, Math.floor(build01 * stages)));
  }

  /** A field at a stage of being dug. */
  dug(type: BuildingTypeId, stage: number): ArtModel | undefined {
    return this.#models.get(dugName(type, stage));
  }

  /** The pieces a fishery's jetty is put together from. */
  jettyDeck(): ArtModel {
    return this.#jetty!.deck;
  }

  jettyPile(): ArtModel {
    return this.#jetty!.pile;
  }

  /** The pieces a harbour's pier is put together from. */
  pier(): {decks: ArtModel[]; post: ArtModel; shaft: ArtModel} {
    return this.#pier!;
  }

  /** What each model weighs, for the report. */
  triangles(): Record<string, number> {
    return Object.fromEntries(
      BUILDING_DEFS.map(d => [
        d.key,
        this.#models.get(String(d.id))!.triangles,
      ]),
    );
  }

  /** What a build needs to draw any paddy without pieces: each stage, which
   * `#joined` puts together with what an upgrade adds (`make` makes those).
   * A part-grown field with tufts missing is drawn with them. */
  async makeEveryPaddy(): Promise<void> {
    const stages: PaddyStage[] = [
      {field: 'water', grown: 0, standing: 1},
      {field: 'frozen', grown: 0, standing: 1},
      {field: 'stubble', grown: 0, standing: 1},
      {field: 'seedlings', grown: 0, standing: 1},
      ...[0.25, 0.5, 0.75, 1].map((grown): PaddyStage => ({
        field: 'green',
        grown,
        standing: 1,
      })),
      ...[0, 0.25, 0.5, 0.75, 1].map((standing): PaddyStage => ({
        field: 'ripe',
        grown: 1,
        standing,
      })),
    ];
    await this.#paddies(
      stages.filter(stage => !this.#models.has(`paddy:${paddyKey(stage)}`)),
    );
    this.#atlas.commit();
  }

  /** A paddy put together from its stage and its upgrades, where there are no
   * pieces to make it from; undefined if the pack has no such stage. */
  #joined(look: PaddyStage): ArtModel | undefined {
    const {field, grown, standing} = look;
    const stage =
      this.#models.get(`paddy:${paddyKey({field, grown, standing})}`) ??
      this.#models.get(`paddy:${paddyKey({field, grown, standing: 1})}`);
    const extras = EXTRAS.filter(e => look[e]).map(e =>
      this.#models.get(`paddy+${e}`)!,
    );
    if (!stage || extras.length === 0) return stage;
    const geometry = joinGeometries([stage, ...extras].map(m => m.geometry));
    return {...stage, geometry, triangles: geometry.index!.count / 3};
  }

  async #paddies(looks: readonly PaddyStage[]): Promise<void> {
    if (looks.length === 0) return;
    const keys = looks.map(look => `paddy:${paddyKey(look)}`);
    for (const key of keys) this.#making.add(key);
    const recipe = this.#recipes.get(B.ricePaddy)!;
    const made = await this.#build(
      looks.map(look => ({...recipe, parts: paddyAt(look)})),
    );
    for (const [i, key] of keys.entries()) {
      this.#models.set(key, made[i]!);
      this.#making.delete(key);
    }
    // A paddy uses no texture the rest did not, but nothing says it never
    // will.
    this.#atlas.commit();
    this.revision++;
  }

  /** Buildings as they stand in the game: each on its footing and under its
   * owner's banner, with its hearth. */
  async #build(recipes: readonly BuildingRecipe[]): Promise<ArtModel[]> {
    const made = await this.#bake(
      recipes.map(recipe => {
        const side = recipe.size;
        // A field brings its own edge, bent onto the ground (tools/art/lib/
        // field.ts): it stands as a terrace, with no footing. Nor has one
        // that stands on piles, or on the ground as it is.
        const bare = recipe.noFooting || isField(recipe);
        const parts: Part[] = bare
          ? [...recipe.parts]
          : [...recipe.parts, ...footing(side)];
        if (!recipe.parts.some(p => 'flag' in p)) parts.push(ownBanner(side));
        return {...recipe, parts};
      }),
    );
    return made.map((model, i) => ({
      ...model,
      hearth: hearthOf(recipes[i]!.hearth),
    }));
  }

  #parts(key: string, size: number, parts: readonly Part[]): Promise<ArtModel> {
    return this.#bake([{key, size: size as 1 | 2 | 3, parts}]).then(
      ([model]) => model!,
    );
  }

  /**
   * The models of designs, in the order given. The pieces of all of them are
   * asked for at once, and none is baked before all are here. Baking is what
   * gives a texture its layer of the atlas, and a model its place among the
   * others; were each baked as its pieces came, the order they arrive in
   * would decide both, and the same sources would make another pack every
   * time (`node tools/art/shipArt.mjs --remake` tells).
   */
  async #bake(designs: readonly Design[]): Promise<ArtModel[]> {
    const library = await this.#library;
    if (!library) {
      throw new Error(
        `no pieces to make ${designs.map(d => d.key).join(', ')} from`,
      );
    }
    const groups = await Promise.all(
      designs.map(({key, size, parts}) =>
        buildRecipe(
          library,
          {key, name: key, size, tell: '', parts},
          // White: a banner's colour is the instance's (bake.ts).
          {team: 0xffffff},
        ),
      ),
    );
    await library.texturesReady();
    return groups.map((group, i) => {
      const {smoke, post, lookouts, ladder} = designs[i]!;
      const geometry = bakeGroup(group, this.#atlas);
      return {
        geometry,
        height: geometry.boundingBox!.max.y / METRES_PER_TILE,
        chimney: smoke
          ? {
              x: smoke[0] / METRES_PER_TILE,
              y: smoke[1] / METRES_PER_TILE,
              z: smoke[2] / METRES_PER_TILE,
            }
          : null,
        post: post ? [post].flat().map(workMark) : null,
        lookouts: lookouts ? lookouts.map(workMark) : null,
        ladder: ladder ? [workMark(ladder[0]), workMark(ladder[1])] : null,
        triangles: geometry.index!.count / 3,
      };
    });
  }
}

/** A design whose art is a field (tools/art/lib/field.ts). */
function isField(recipe: BuildingRecipe): boolean {
  return recipe.parts.some(p => 'field' in p);
}

/** The names a building's scaffold and a field's stages are kept under. */
function scaffoldName(type: BuildingTypeId): string {
  return `scaffold:${type}`;
}

function dugName(type: BuildingTypeId, stage: number): string {
  return `dug:${type}:${stage}`;
}

/** A recipe's work place, in tiles. */
function workMark(place: WorkPlace): WorkMark {
  return {
    x: place.x / METRES_PER_TILE,
    y: (place.up ?? 0) / METRES_PER_TILE,
    z: place.z / METRES_PER_TILE,
    heading: (place.face * Math.PI) / 180,
    work: place.work ?? 0,
    seconds: place.seconds ?? 12,
  };
}

/** A recipe's hearth, in tiles. */
function hearthOf(hearth: BuildingRecipe['hearth']): Hearth | null {
  if (!hearth) return null;
  const [x, y, z] = hearth.at;
  return {
    x: x / METRES_PER_TILE,
    y: y / METRES_PER_TILE,
    z: z / METRES_PER_TILE,
    long: hearth.size[0] / 2 / METRES_PER_TILE,
    wide: hearth.size[1] / 2 / METRES_PER_TILE,
    flame: hearth.flame / METRES_PER_TILE,
    tongues: hearth.tongues,
    sparks: hearth.sparks ?? 0,
  };
}
