/**
 * Everything drawn for the buildings: their models, the goods stacked beside
 * them, smoke from the ones at work, an amber frame round the ones whose
 * goods are not being collected, and a badge over each of the viewer's that
 * has stopped.
 */
import * as THREE from 'three';
import type {PaddyStage} from '../../tools/art/designs/buildings/ricePaddy.ts';
import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
import type {BuildingSnap} from '../protocol/messages.ts';
import {SEAT_COLOURS} from '../shared/seatColours.ts';
import {buildingDef} from '../sim/defs/buildings.ts';
import {
  addGoods,
  goodCount,
  goodEntries,
  totalGoods,
  type GoodAmounts,
} from '../sim/defs/goods.ts';
import {upgradeDef} from '../sim/defs/upgrades.ts';
import type {GameEvent} from '../sim/events.ts';
import {
  doorTile,
  footprintCentre,
  footprintOf,
  type Facing,
  isTurned,
} from '../sim/footprint.ts';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as Event from '../sim/ids/eventKindEnum.ts';
import * as Pile from '../sim/ids/pileIdEnum.ts';
import type {
  BuildingTypeId as BuildingType,
  EntityId,
  GoodId,
  Owner,
  PileId,
} from '../sim/ids/types.ts';
import type {MapView} from '../sim/map.ts';
import type {ArtModel} from './art/buildingKit.ts';
import type {BuildingLayer} from './art/buildingLayer.ts';
import type {Effects} from './art/effects.ts';
import type {ForgeFire} from './art/forgeFire.ts';
import {jettyPieces, pierPieces, type JettyPiece} from './art/jettyPieces.ts';
import {LIFT} from './art/scaffold.ts';
import {insideKindOf, smokeKindOf, type Smoke} from './art/smoke.ts';
import {
  burnAdjust,
  carriesOut,
  givesOf,
  haulOf,
  HAUL_MOST,
  putDown,
  settle,
  settleFeed,
  takesOf,
  takeUp,
  draw,
  type Burn,
  type HaulPile,
} from './carryOut.ts';
import {
  collapsePose,
  collapseStyle,
  demolishedAt,
  showsCollapse,
  showsFinish,
  type BuildingEnd,
  type CollapsePose,
  type CollapseStyle,
} from './collapse.ts';
import type {Field} from './fieldSpot.ts';
import {FireGlow} from './fireGlow.ts';
import {floorUnder} from './floor.ts';
import type {Fog} from './fog.ts';
import type {GoodsLayer} from './goodsLayer.ts';
import {BuildingBars} from './healthBar.ts';
import {heightAt, WATER_SURFACE} from './heights.ts';
import {JETTY_WIDTH, onJetty, type Jetty} from './jetty.ts';
import type {Deck} from './jettyWalk.ts';
import {addLookouts, type Lookouts} from './lookouts.ts';
import {markerFor} from './markerChoice.ts';
import type {Markers} from './markers.ts';
import {fieldCalendar, paddyLook} from './paddyLook.ts';
import {WALL} from './palette.ts';
import {bodyBox} from './picking.ts';
import type {Pier} from './pier.ts';
import {
  angleAxes,
  doorAxes,
  INPUT_PILE,
  layPile,
  OUTPUT_PILE,
} from './piles.ts';
import type {PileItem, PileShape, PileSpecs} from './piles.ts';
import {
  BODY,
  placeAtDoor,
  placeStand,
  REACH,
  type PileSlot,
  type Piles,
} from './pileSlot.ts';
import {addPost, type Posts} from './postSpot.ts';
import {markOf, type Mark} from './selectionLayer.ts';
import {JettyFits, stanceOf, type Stance} from './stances.ts';

/** Of each good in a store, this many stand outside as a sample of it. */
const STORE_SAMPLE = 3;

interface Shown {
  key: string;
  snap: BuildingSnap;
  model: ArtModel;
  matrix: THREE.Matrix4;
  tint: THREE.Color;
  jetty: JettyPiece[];
  floor: number;
  stance: Stance;
  /** Whether the seat sees it now: what was drawn last frame. */
  seen: boolean;
  /** Piles, as laid out when the building or what is in them last
   * changed. */
  piles: PileAt[];
  /** The kinds of each pile's columns, in the order they were begun, so
   * that what joins or leaves a pile moves nothing else in it (layPile). */
  kept: Map<PileId, GoodId[]>;
  /** The places in them asked for since, by pile, good and place. */
  slots: Map<number, Laid | null>;
  /** A paddy's field, whose water is drawn apart from its model. */
  paddy?: PaddyStage | undefined;
  /** A field's site: `model` is a stage of its being dug. */
  dug: boolean;
}

/** A building on its way into the ground: what it was drawn with, kept from
 * the roster it has left. */
interface Falling {
  entry: Shown;
  style: CollapseStyle;
  /** Seconds, on the game's clock, when it began. */
  start: number;
  seed: number;
  /** The middle of its footprint, tiles. */
  x: number;
  z: number;
}

/** The most buildings drawn coming down at once: a hundred lost in one
 * stroke are not worth a hundred sets of instances, and past this they
 * simply go, as they did before there was a fall. */
const MOST_FALLING = 48;

/** One good's place in a pile, and whether it can be reached from the end
 * the pile grows to (`near`) and from its other end. */
interface Laid {
  item: PileItem;
  near: boolean;
  far: boolean;
}

/**
 * Whether a good can be taken from an end of its pile, or set down there:
 * it is short enough to be reached from its end, and nothing lies beyond it
 * on that `side` (-1 the end the pile grows to, 1 the other). `later` are
 * those yet to come, which are in nobody's way.
 */
function endFree(
  item: PileItem,
  side: number,
  items: readonly PileItem[],
  later: ReadonlySet<PileItem>,
  specs: PileSpecs,
): boolean {
  const spec = specs(item.good);
  if (spec.width / 2 > REACH) return false;
  return !items.some(
    o =>
      !later.has(o) &&
      side * (o.along - item.along) > SLACK &&
      Math.abs(o.out - item.out) <
        (spec.depth + specs(o.good).depth) / 2 + BODY,
  );
}

const SLACK = 1e-6;

interface PileAt {
  kind: PileId;
  /** All that is in it; a store shows only some (`shownIn`). */
  goods: GoodAmounts;
  items: PileItem[];
  /** The middle of the pile's first row, and the height it stands on. */
  x: number;
  z: number;
  ground: number;
  /** Map directions along the wall and away from it. */
  along: [number, number];
  out: [number, number];
}

/** The materials of a site, or of an upgrade, that have arrived: its cost
 * less what it still waits for. */
export function delivered(b: BuildingSnap): GoodAmounts {
  const out: GoodAmounts = {};
  const cost =
    b.state === BuildingState.built && b.upgrade !== 0
      ? upgradeDef(b.upgrade).cost
      : buildingDef(b.type).cost;
  for (const [good, n] of goodEntries(cost)) {
    const here = n - goodCount(b.needs, good);
    if (here > 0) addGoods(out, good, here);
  }
  return out;
}

function sample(stock: GoodAmounts): GoodAmounts {
  const out: GoodAmounts = {};
  for (const [good, n] of goodEntries(stock)) {
    if (n > 0) out[good] = Math.min(STORE_SAMPLE, n);
  }
  return out;
}

/** Where each pile stands: from the door along the wall, and out past the wall, in tiles. */
type Place = readonly [sideways: number, beyond: number];

/** The yards, palisades and props fill their footprints and would hide a pile
 * inside, so all stand just outside the front. */
const PLACES = {
  outputs: [0.2, 0.5],
  quay: [-1.45, 0.4],
  inputs: [-0.65, 0.16],
  delivered: [0.2, 0.24],
  sample: [1.15, 0.16],
} as const satisfies Record<string, Place>;

/** The piles a building may have, as the sim knows them: what is in each,
 * where it stands and how it is stacked. */
const PILES: readonly {
  kind: PileId;
  place: Place;
  shape: PileShape;
  goods(b: BuildingSnap): GoodAmounts;
}[] = [
  {
    kind: Pile.outputs,
    place: PLACES.outputs,
    shape: OUTPUT_PILE,
    goods: b => b.outputs,
  },
  // What waits for a boat stands apart: carriers leave it where it is.
  {kind: Pile.quay, place: PLACES.quay, shape: OUTPUT_PILE, goods: b => b.quay},
  {
    kind: Pile.inputs,
    place: PLACES.inputs,
    shape: INPUT_PILE,
    goods: b => b.inputs,
  },
  {
    kind: Pile.materials,
    place: PLACES.delivered,
    shape: INPUT_PILE,
    goods: b => (building(b) ? delivered(b) : NOTHING),
  },
  {
    kind: Pile.stock,
    place: PLACES.sample,
    shape: OUTPUT_PILE,
    goods: b => (building(b) ? NOTHING : b.stock),
  },
];
const NOTHING: GoodAmounts = {};

/** Being built, or having an upgrade built: its materials lie outside, and
 * nothing of its stock shows. */
const building = (b: BuildingSnap): boolean =>
  b.state === BuildingState.site || b.upgrade !== 0;

/** What of a pile's goods is drawn: of a store's, a sample. */
const shownIn = (kind: PileId, goods: GoodAmounts): GoodAmounts =>
  kind === Pile.stock ? sample(goods) : goods;

/** Changes what the buildings were last told is in a pile, for what the
 * view has seen change hands since (`Buildings.correct`). */
type Adjust = (kind: PileId, goods: GoodAmounts) => GoodAmounts;

/** Where a building's pile stands, whatever is in it. The piles keep their
 * places about the door as the building turns: laid out by its side, and
 * turned with its walls. */
function placeOf(
  b: BuildingSnap,
  [sideways, beyond]: Place,
): Pick<PileAt, 'x' | 'z' | 'along' | 'out'> {
  const f = footprintOf(b);
  const side = doorAxes(b.facing);
  const {out, along} = angleAxes(b.angle);
  const door = doorTile(f, b.facing);
  const cx = f.x + f.side / 2;
  const cz = f.y + f.side / 2;
  const across =
    (door.x + 0.5 - cx) * side.along[0] +
    (door.y + 0.5 - cz) * side.along[1] +
    sideways;
  const forward = f.side / 2 + beyond;
  return {
    x: cx + along[0] * across + out[0] * forward,
    z: cz + along[1] * across + out[1] * forward,
    along,
    out,
  };
}

function pilesOf(
  b: BuildingSnap,
  specs: PileSpecs,
  kept: Map<PileId, GoodId[]>,
  adjust: Adjust | null,
  groundAt: (b: BuildingSnap, x: number, z: number) => number,
): PileAt[] {
  const piles: PileAt[] = [];
  for (const pile of PILES) {
    const {kind, place, shape} = pile;
    const goods = adjust ? adjust(kind, pile.goods(b)) : pile.goods(b);
    if (totalGoods(goods) === 0) {
      kept.delete(kind);
      continue;
    }
    const at = placeOf(b, place);
    let columns = kept.get(kind);
    if (!columns) kept.set(kind, (columns = []));
    piles.push({
      kind,
      goods,
      items: layPile(shownIn(kind, goods), shape, specs, columns),
      ground: groundAt(b, at.x, at.z),
      ...at,
    });
  }
  return piles;
}

function decksOf(shown: ReadonlyMap<EntityId, Shown>): Deck[] {
  const decks: Deck[] = [];
  for (const {snap, stance} of shown.values()) {
    if (!stance.jetty || snap.state !== BuildingState.built) continue;
    decks.push({
      owner: snap.owner,
      footprint: footprintOf(snap),
      jetty: stance.jetty,
    });
  }
  return decks;
}

/** The ray as it meets a building turned `turn` about (x, z), put the way
 * round in which that building is square to the grid. */
function intoFrame(
  ray: THREE.Ray,
  x: number,
  z: number,
  turn: number,
): THREE.Ray {
  const middle = new THREE.Vector3(x, 0, z);
  const out = ray.clone();
  out.origin.sub(middle).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -turn);
  out.origin.add(middle);
  out.direction.applyAxisAngle(THREE.Object3D.DEFAULT_UP, -turn);
  return out;
}

/** Boxes along a jetty's planks, for the pointer to meet. */
function jettyBoxes(jetty: Jetty): THREE.Box3[] {
  const boxes: THREE.Box3[] = [];
  const half = JETTY_WIDTH / 2;
  for (let along = half; along < jetty.length + half; along += half) {
    const at = onJetty(jetty, Math.min(along, jetty.length - half));
    boxes.push(
      new THREE.Box3(
        new THREE.Vector3(at.x - half, WATER_SURFACE, at.z - half),
        new THREE.Vector3(at.x + half, jetty.level + 0.08, at.z + half),
      ),
    );
  }
  return boxes;
}

/** A good that is not drawn in its pile goes in and comes out at the door:
 * this far inside the wall and above the floor, in tiles. */
const DOORWAY_IN = 0.05;
const DOORWAY_UP = 0.1;
/** A pile stands this far clear of the ground, in tiles. */
const PILE_CLEAR = 0.02;

/** What has changed hands since the buildings were last told. */
interface Correction {
  building: EntityId;
  pile: PileId;
  good: GoodId;
  delta: number;
  tick: number;
}

const tileKey = (x: number, y: number): number => y * 65536 + x;

/** Room round a building's sphere for the shadow it throws into view. */
const SHADOW_ROOM = 2;

/** How far over the roof a health bar floats, in tiles. */
const BAR_CLEAR = 0.12;

/** Draw a laid pile, one object for each good, with scratch to compose in. A
 * good's long side lies along the wall. Heaps lie on the ground with it too
 * (heaps.ts). */
export function drawPile(
  pile: Pick<PileAt, 'items' | 'x' | 'z' | 'ground' | 'along' | 'out'>,
  goods: GoodsLayer,
  matrix: THREE.Matrix4,
  at: THREE.Vector3,
  turn: THREE.Quaternion,
  scale: THREE.Vector3,
): void {
  const {along, out} = pile;
  turn.setFromAxisAngle(
    THREE.Object3D.DEFAULT_UP,
    Math.atan2(-along[1], along[0]),
  );
  scale.setScalar(1);
  for (const item of pile.items) {
    at.set(
      pile.x + along[0] * item.along + out[0] * item.out,
      pile.ground + PILE_CLEAR + item.level * goods.pile(item.good).step,
      pile.z + along[1] * item.along + out[1] * item.out,
    );
    goods.add(item.good, matrix.compose(at, turn, scale));
  }
}

/** Where a pile slot was found: in the pile, in the doorway (not drawn in
 * the pile), or nowhere (the building is not in sight). */
const NOWHERE = 0;
const AT_DOOR = 1;
const ON_PILE = 2;
type Placed = typeof NOWHERE | typeof AT_DOOR | typeof ON_PILE;

export class Buildings implements Piles, HaulPile {
  readonly group = new THREE.Group();
  #map: MapView;
  #fog: Fog;
  #viewer: Owner;
  #shown = new Map<EntityId, Shown>();
  /** The sim's tick as last told: the time of year, for the fields. */
  #tick = 0;
  #fits = new JettyFits();
  #decks: Deck[] = [];
  #piers: Pier[] = [];
  /** This frame's buildings whose goods nobody collects
   * (selectionLayer.ts rings them). */
  #waiting: Mark[] = [];
  /** Firelight at the workshops that burn (fireGlow.ts). */
  #glow: FireGlow;
  /** The bars over the hurt buildings in sight (healthBar.ts). */
  #bars = new BuildingBars();
  /** Which way the camera looks (Camera.heading), for the bars to face it. */
  heading = 0;
  /** What the models are drawn with: the ghost is too. */
  readonly art: BuildingLayer;
  /** The room each good takes. */
  #specs: PileSpecs;
  /** The chimneys' smoke, and the fire in the hearths, whose owner begins and
   * ends them round `frame`. */
  #plumes: Smoke;
  #flames: ForgeFire;
  /** The art kit's, when the buildings were last made from it. */
  #artRevision: number;
  #last: ReadonlyMap<EntityId, BuildingSnap> = new Map();
  #sphere = new THREE.Sphere();
  /** The built paddies, kept up to date in place, for the farmers drawn in
   * them (fieldSpot.ts). */
  readonly fields: Field[] = [];
  /** Where each building's worker stands at work, by door tile. */
  readonly posts: Posts = new Map();
  /** Where those at a tower's bows stand, by its middle (lookouts.ts). */
  readonly lookouts: Lookouts = new Map();
  /** Each building by its door tile, for whoever comes to its piles. */
  #doors = new Map<number, Shown>();
  /** What the view has seen change hands that the buildings, as last told,
   * do not have yet. */
  #corrections: Correction[] = [];
  /** By building, its burn, whose goods are drawn on the pile as its worker
   * is seen to bring them out (carryOut.ts). */
  #burns = new Map<EntityId, Burn>();
  /** By burn, its building's piles as last seen. */
  #seen = new WeakMap<Burn, Pick<BuildingSnap, 'inputs' | 'outputs'>>();
  /** By burn, the tick its pace is measured from, and how far it was then. */
  #started = new WeakMap<Burn, {at: number; progress01: number}>();
  /** Buildings coming down, and where the dust they raise is drawn. */
  #falling: Falling[] = [];
  #effects: Effects;
  /** The game's clock, seconds, as of the last frame. */
  #now = 0;
  /** How the buildings that left the roster this update ended, by the news. */
  #ends: readonly BuildingEnd[] = [];
  #pose: CollapsePose = {
    sink: 0,
    tiltX: 0,
    tiltZ: 0,
    squash: 1,
    shakeX: 0,
    shakeZ: 0,
    done: false,
  };
  #fall = new THREE.Matrix4();
  #step = new THREE.Matrix4();
  #moved = new THREE.Matrix4();
  #lean = new THREE.Euler();
  #matrix = new THREE.Matrix4();
  #at = new THREE.Vector3();
  #turn = new THREE.Quaternion();
  #scale = new THREE.Vector3();

  /** Draw for another seat (a replay). */
  watch(viewer: Owner): void {
    this.#viewer = viewer;
  }

  constructor(
    map: MapView,
    fog: Fog,
    viewer: Owner,
    art: BuildingLayer,
    {
      piles,
      smoke,
      fire,
      effects,
    }: {piles: PileSpecs; smoke: Smoke; fire: ForgeFire; effects: Effects},
  ) {
    this.#map = map;
    this.#fog = fog;
    this.#viewer = viewer;
    this.art = art;
    this.#specs = piles;
    this.#plumes = smoke;
    this.#flames = fire;
    this.#artRevision = art.kit.revision;
    this.#glow = new FireGlow(fog);
    this.#effects = effects;
    this.group.add(art.group, this.#glow.mesh, this.#bars.object);
  }

  /** The marks over them, which the water does not mirror. */
  get marks(): readonly THREE.Object3D[] {
    return [this.#bars.object];
  }

  /** Note the time. True if the fields are due a new look, for which
   * `update` must be called. */
  setTime(tick: number): boolean {
    const due = fieldCalendar(tick) !== fieldCalendar(this.#tick);
    this.#tick = tick;
    // The buildings as of this tick have all that changed hands by it.
    const stale = this.#corrections.filter(c => c.tick <= tick);
    if (stale.length > 0) {
      this.#corrections = this.#corrections.filter(c => c.tick > tick);
      for (const {building} of stale) {
        const entry = this.#shown.get(building);
        if (entry) this.#lay(entry);
      }
    }
    return due;
  }

  /** Lays a building's piles out afresh. */
  #lay(entry: Shown): void {
    const {snap} = entry;
    const burn = this.#burns.get(snap.id);
    const adjust: Adjust | null =
      burn || this.#corrections.some(c => c.building === snap.id)
        ? (kind, goods) => {
            let out = goods;
            for (const c of this.#corrections) {
              if (c.building !== snap.id || c.pile !== kind) continue;
              if (out === goods) out = {...goods};
              out[c.good] = Math.max(0, goodCount(out, c.good) + c.delta);
            }
            if (burn) {
              const its = kind === Pile.outputs ? burn.gives : burn.takes;
              for (const good of new Set(its)) {
                const n = burnAdjust(burn, kind, good);
                if (n === 0) continue;
                if (out === goods) out = {...goods};
                out[good] = Math.max(0, goodCount(out, good) + n);
              }
            }
            return out;
          }
        : null;
    entry.piles = pilesOf(snap, this.#specs, entry.kept, adjust, (b, x, z) =>
      this.#groundAt(b, entry.floor, x, z),
    );
    entry.slots.clear();
  }

  /** The height a pile at (x, z) stands on: the ground, or the building's
   * floor inside its walls, where that is raised. */
  #groundAt(b: BuildingSnap, floor: number, x: number, z: number): number {
    const f = footprintOf(b);
    const {along, out} = angleAxes(b.angle);
    const half = f.side / 2;
    const dx = x - f.x - half;
    const dz = z - f.y - half;
    const inside =
      Math.abs(dx * along[0] + dz * along[1]) < half &&
      Math.abs(dx * out[0] + dz * out[1]) < half;
    const under = heightAt(this.#map, x, z);
    return inside ? Math.max(under, floor) : under;
  }

  takeUp(burn: Burn): void {
    takeUp(burn);
    const entry = this.#doors.get(tileKey(burn.doorX, burn.doorY));
    if (entry) this.#lay(entry);
  }

  setDown(burn: Burn): void {
    if (putDown(burn)) {
      this.#started.set(burn, {at: this.#tick, progress01: burn.progress01});
    }
    const entry = this.#doors.get(tileKey(burn.doorX, burn.doorY));
    if (entry) this.#lay(entry);
  }

  /** Follows the burn of a building whose worker brings its goods out, as
   * `b` has it. */
  #burn(b: BuildingSnap): void {
    if (!carriesOut(b.type) || b.state !== BuildingState.built || !b.staffed) {
      this.#burns.delete(b.id);
      return;
    }
    const now = this.#tick;
    let burn = this.#burns.get(b.id);
    if (!burn) {
      const door = doorTile(footprintOf(b), b.facing);
      const haul = haulOf(b.type);
      burn = {
        recipe: Math.max(0, b.recipe),
        rakes: haul.rakes,
        feed: haul.feed,
        doorX: door.x,
        doorY: door.y,
        gives: givesOf(b.type, Math.max(0, b.recipe)),
        progress01: b.progress01,
        endsAt: Infinity,
        down: 0,
        landed: false,
        since: now,
        settles: 0,
        takes: takesOf(b.type, Math.max(0, b.recipe)),
        drawn: false,
        drawnAt: now,
        fed: 0,
        feeds: 0,
      };
      this.#burns.set(b.id, burn);
      this.#started.set(burn, {at: now, progress01: b.progress01});
    }
    const recipe = Math.max(0, b.recipe);
    const next = takesOf(b.type, recipe);
    // Only a burn puts goods on that pile, in the tick it ends, when its
    // progress goes back to nothing: that tells it even where a carrier took
    // one off the pile in the same tick, which the count would hide.
    // Against the piles as this burn last saw them, never another's view: a
    // burn begun afresh (a resync, a burner come) infers nothing from a jump
    // it did not see; and a snapshot changed where it lies (the menu's
    // village) is no record of what it was.
    const seen = this.#seen.get(burn);
    this.#seen.set(burn, {inputs: b.inputs, outputs: b.outputs});
    let rose = b.progress01 < burn.progress01;
    for (const [good, n] of goodEntries(b.outputs)) {
      if (seen && n > goodCount(seen.outputs, good)) rose = true;
    }
    // Only a burn's beginning takes logs off the input pile.
    for (const good of new Set([...burn.takes, ...next])) {
      if (seen && goodCount(b.inputs, good) < goodCount(seen.inputs, good)) {
        burn.takes = next;
        draw(burn, now);
        break;
      }
    }
    if (rose && burn.gives.length > 0) {
      burn.landed = true;
      burn.since = now;
    }
    // A building with several recipes gives the one in hand, once what the
    // last gave is all brought out: after the output seen to rise above is
    // told as the last recipe's, even if the next cycle began in the same
    // update. What it takes is the one in hand when the inputs leave the pile
    // (above): the next cycle begins before the last one's goods are all
    // brought, so the two are not told together.
    if (recipe !== burn.recipe && !burn.landed && burn.down === 0) {
      burn.recipe = recipe;
      burn.gives = givesOf(b.type, recipe);
    }
    // When it ends, at the pace it has gone since it began.
    let from = this.#started.get(burn)!;
    if (b.progress01 < burn.progress01) {
      from = {at: now, progress01: b.progress01};
      this.#started.set(burn, from);
    }
    burn.progress01 = b.progress01;
    // Over a few of its steps at least: told in fortieths.
    const pace =
      b.progress01 - from.progress01 >= 0.1
        ? (b.progress01 - from.progress01) / (now - from.at)
        : 0;
    burn.endsAt =
      pace > 0 && b.progress01 > 0 ? now + (1 - b.progress01) / pace : Infinity;
  }

  correct(
    doorX: number,
    doorY: number,
    pile: PileId,
    good: GoodId,
    delta: number,
    tick: number,
  ): void {
    if (tick <= this.#tick) return;
    const entry = this.#doors.get(tileKey(doorX, doorY));
    if (!entry) return;
    this.#corrections.push({building: entry.snap.id, pile, good, delta, tick});
    this.#lay(entry);
  }

  slot(
    doorX: number,
    doorY: number,
    pile: PileId,
    good: GoodId,
    index: number,
    more: number,
    fromX: number,
    fromZ: number,
    stand: number,
    out: PileSlot,
  ): boolean {
    const placed = this.#slot(
      doorX,
      doorY,
      pile,
      good,
      index,
      more,
      fromX,
      fromZ,
      stand,
      out,
    );
    return placed !== NOWHERE;
  }

  onPile(
    doorX: number,
    doorY: number,
    pile: PileId,
    good: GoodId,
    index: number,
    fromX: number,
    fromZ: number,
    out: PileSlot,
  ): boolean {
    const placed = this.#slot(
      doorX,
      doorY,
      pile,
      good,
      index,
      index < 0 ? 0 : 1,
      fromX,
      fromZ,
      0,
      out,
    );
    return placed === ON_PILE;
  }

  #slot(
    doorX: number,
    doorY: number,
    pile: PileId,
    good: GoodId,
    index: number,
    more: number,
    fromX: number,
    fromZ: number,
    stand: number,
    out: PileSlot,
  ): Placed {
    const entry = this.#doors.get(tileKey(doorX, doorY));
    if (!entry?.seen) return NOWHERE;
    const {snap: b, floor} = entry;
    const kind = PILES.find(p => p.kind === pile);
    if (!kind) return NOWHERE;
    const at = entry.piles.find(p => p.kind === pile);
    const here = goodCount(at?.goods ?? NOTHING, good);
    // Which of that good it is, counting from the first laid.
    const nth = here + index;
    const key = ((pile * 64 + good) * 64 + index + 32) * 64 + more;
    const place = at ?? placeOf(b, kind.place);
    const [ax, az] = place.along;
    const [ox, oz] = place.out;
    let laid = entry.slots.get(key);
    if (laid === undefined) {
      laid = null;
      if (nth >= 0) {
        // The pile as it is, or as it will be with those to come.
        const goods = {...at?.goods, [good]: here + Math.max(0, more)};
        const items = layPile(shownIn(pile, goods), kind.shape, this.#specs, [
          ...(entry.kept.get(pile) ?? []),
        ]);
        const ours = items.filter(i => i.good === good);
        const item = ours[nth];
        if (item) {
          const later = new Set(ours.slice(nth));
          laid = {
            item,
            near: endFree(item, -1, items, later, this.#specs),
            far: endFree(item, 1, items, later, this.#specs),
          };
        }
      }
      entry.slots.set(key, laid);
    }
    const spec = this.#specs(good);
    if (laid) {
      const {item} = laid;
      const ground = at?.ground ?? this.#groundAt(b, floor, place.x, place.z);
      out.x = place.x + ax * item.along + ox * item.out;
      out.y = ground + PILE_CLEAR + item.level * spec.step;
      out.z = place.z + az * item.along + oz * item.out;
      out.turn = Math.atan2(-az, ax);
      placeStand(
        out,
        ax,
        az,
        ox,
        oz,
        laid.near,
        laid.far,
        spec.depth,
        fromX,
        fromZ,
        stand,
      );
      return ON_PILE;
    }
    // In at the door.
    const door = placeOf(b, [0, -DOORWAY_IN]);
    out.x = door.x;
    out.y = Math.max(floor, heightAt(this.#map, door.x, door.z)) + DOORWAY_UP;
    out.z = door.z;
    out.turn = Math.atan2(-door.along[1], door.along[0]);
    placeAtDoor(out, ax, az, ox, oz, stand);
    return AT_DOOR;
  }

  /** How the buildings that are about to leave were lost, as the news tells
   * it: a demolition looks different from a fight. Told before the roster
   * that has them gone, each time. */
  heardOf(events: readonly GameEvent[]): void {
    const ends: BuildingEnd[] = [];
    for (const e of events) {
      if (e.kind === Event.buildingDestroyed) {
        ends.push({x: e.x, y: e.y, demolished: e.demolished});
      }
    }
    this.#ends = ends;
  }

  /** `settle` is whether buildings that have left the roster come down in
   * view: not when the roster is a new picture of the world (a resync, a
   * loaded save), where what is missing was gone before this view looked. */
  update(buildings: ReadonlyMap<EntityId, BuildingSnap>, settle = true): void {
    this.#last = buildings;
    // A new picture of the world says nothing of what happened between it
    // and the last: each burn is followed afresh from it.
    if (!settle) this.#burns.clear();
    this.fields.length = 0;
    this.posts.clear();
    this.lookouts.clear();
    this.#doors.clear();
    for (const [id, entry] of this.#shown) {
      if (buildings.has(id)) continue;
      this.#shown.delete(id);
      this.#burns.delete(id);
      if (settle) this.#settle(entry);
    }
    this.#ends = [];
    const stances = this.#fits.stances(this.#map, buildings);
    for (const [id, b] of buildings) {
      const stance = stances.get(id) ?? stanceOf(this.#map, b);
      // A stage has its own height.
      const staged = stance.stage;
      const field = this.art.kit.isField(b.type);
      const floor =
        staged?.level ?? floorUnder(this.#map, footprintOf(b), field);
      const site = b.state === BuildingState.site;
      // A field is dug in stages, each a model of its own.
      const dug =
        site && field ? this.art.kit.dugStage(b.type, b.build01) : undefined;
      const paddy =
        !site && b.type === BuildingTypeId.ricePaddy
          ? paddyLook(b, this.#tick)
          : undefined;
      // Only what the model is made from; remade when any of it changes.
      const key = [
        b.type,
        b.owner,
        b.state,
        dug,
        b.facing,
        b.angle,
        b.x,
        b.y,
        b.upgrade,
        floor.toFixed(2),
        stance.turn.toFixed(3),
        stance.jetty?.length.toFixed(2),
        stance.pier
          ? [stance.pier.line.turn, stance.pier.line.length, stance.pier.line.x]
              .map(n => n.toFixed(2))
              .join()
          : '',
        staged ? [staged.x, staged.z].map(n => n.toFixed(2)).join() : '',
        paddy ? [...Object.values(paddy), this.#artRevision].join() : '',
      ].join();
      let entry = this.#shown.get(id);
      this.#burn(b);
      if (
        settle &&
        entry &&
        showsFinish({
          site: entry.snap.state === BuildingState.site,
          build01: entry.snap.build01,
          built: b.state === BuildingState.built,
          field,
          seen: entry.seen,
        })
      ) {
        const at = footprintCentre(footprintOf(b));
        const {size} = buildingDef(b.type);
        this.#effects.burst(at.x, floor, at.y, size, 'finished', b.id);
      }
      if (entry?.key !== key) {
        entry = this.#make(b, key, floor, stance, paddy, dug);
        this.#shown.set(id, entry);
      }
      entry.snap = b;
      this.#lay(entry);
      const door = doorTile(footprintOf(b), b.facing);
      this.#doors.set(tileKey(door.x, door.y), entry);
      if (entry.model.post && b.state === BuildingState.built) {
        addPost(this.posts, {
          x: b.x,
          y: b.y,
          side: buildingDef(b.type).size,
          facing: b.facing,
          floor,
          turn: stance.turn,
          worker: buildingDef(b.type).worker,
          marks: entry.model.post,
          ...(this.#burns.has(id) ? {burn: this.#burns.get(id)} : {}),
        });
      }
      if (entry.model.lookouts && b.state === BuildingState.built) {
        const side = buildingDef(b.type).size;
        addLookouts(
          this.lookouts,
          {x: b.x, y: b.y, side, floor, turn: stance.turn},
          entry.model.lookouts,
          entry.model.ladder,
        );
      }
      if (paddy) {
        this.fields.push({
          x: b.x,
          y: b.y,
          side: buildingDef(b.type).size,
          facing: b.facing,
          floor,
          turn: stance.turn,
          look: paddy,
        });
      }
    }
    this.#decks = decksOf(this.#shown);
    this.#piers = [];
    for (const {snap, stance} of this.#shown.values()) {
      if (stance.pier && snap.state === BuildingState.built) {
        this.#piers.push(stance.pier);
      }
    }
  }

  /** A building that has left the roster comes down where the viewer can
   * see it: its model kept and let into the ground (`#drawFalling`), and a
   * cloud of dust raised at its feet. */
  #settle(entry: Shown): void {
    const {snap: b} = entry;
    if (
      !showsCollapse({
        built: b.state === BuildingState.built,
        field: this.art.kit.isField(b.type),
        seen: entry.seen,
      }) ||
      this.#falling.length >= MOST_FALLING
    ) {
      return;
    }
    const at = footprintCentre(footprintOf(b));
    const style = collapseStyle(demolishedAt(this.#ends, at.x, at.y));
    this.#effects.burst(
      at.x,
      entry.floor,
      at.y,
      buildingDef(b.type).size,
      style,
      b.id,
    );
    this.#falling.push({
      entry,
      style,
      start: this.#now,
      seed: b.id,
      x: at.x,
      z: at.y,
    });
  }

  /** Every building on its way down, this frame's pose of it, drawn with the
   * rest. Its pieces keep the places they were drawn in, moved as one about
   * the middle of the footprint: shaken, leaned, squashed and let down. */
  #drawFalling(frustum: THREE.Frustum): void {
    for (let i = this.#falling.length - 1; i >= 0; i--) {
      const f = this.#falling[i]!;
      const {entry} = f;
      const pose = collapsePose(
        f.style,
        this.#now - f.start,
        f.seed,
        this.#pose,
      );
      if (pose.done) {
        // The order they fall in is nobody's business.
        this.#falling[i] = this.#falling[this.#falling.length - 1]!;
        this.#falling.pop();
        continue;
      }
      const {height} = entry.model;
      const side = buildingDef(entry.snap.type).size;
      this.#sphere.center.set(f.x, entry.floor + height / 2, f.z);
      // A jetty reaches a good way out: room for it.
      this.#sphere.radius = side * 0.75 + height / 2 + SHADOW_ROOM + 4;
      if (!frustum.intersectsSphere(this.#sphere)) continue;
      // Down past the roofline and a little more: out of sight, not through
      // to the other side.
      const drop = (height + 0.3) * pose.sink;
      const {art} = this;
      this.#fall
        .makeTranslation(
          f.x + pose.shakeX,
          entry.floor - drop,
          f.z + pose.shakeZ,
        )
        .multiply(
          this.#step.makeRotationFromEuler(
            this.#lean.set(pose.tiltX, 0, pose.tiltZ),
          ),
        )
        .multiply(this.#step.makeScale(1, pose.squash, 1))
        .multiply(this.#step.makeTranslation(-f.x, -entry.floor, -f.z));
      const {tint} = entry;
      for (const piece of entry.jetty) {
        art.add(
          piece.model,
          this.#moved.multiplyMatrices(this.#fall, piece.matrix),
          tint,
        );
      }
      art.add(
        entry.model,
        this.#moved.multiplyMatrices(this.#fall, entry.matrix),
        tint,
      );
    }
  }

  /** The jetties of the built fisheries, where they are drawn. */
  decks(): readonly Deck[] {
    return this.#decks;
  }

  /** The piers of the built harbours, where they are drawn. */
  piers(): readonly Pier[] {
    return this.#piers;
  }

  /** How a building not yet placed would stand: as the newest of all. */
  preview(b: {
    type: BuildingType;
    x: number;
    y: number;
    facing: Facing;
    angle: number;
  }): Stance {
    return stanceOf(this.#map, b, this.#fits.jetties());
  }

  /** The nearest building the ray meets, or -1. */
  hit(ray: THREE.Ray): {id: EntityId; distance: number} {
    const box3 = new THREE.Box3();
    const at = new THREE.Vector3();
    let id = -1;
    let distance = Infinity;
    for (const [key, {snap, model, floor, stance}] of this.#shown) {
      const planks = stance.jetty ?? stance.pier?.line;
      for (const spot of planks ? jettyBoxes(planks) : []) {
        if (!ray.intersectBox(spot, at)) continue;
        const d = at.distanceTo(ray.origin);
        if (d < distance) {
          distance = d;
          id = key;
        }
      }
      const side = buildingDef(snap.type).size;
      bodyBox(snap.x, snap.y, side, floor, model.height, box3);
      const seen = isTurned(snap.angle)
        ? intoFrame(ray, snap.x + side / 2, snap.y + side / 2, stance.turn)
        : ray;
      if (!seen.intersectBox(box3, at)) continue;
      const d = at.distanceTo(seen.origin);
      if (d < distance) {
        distance = d;
        id = key;
      }
    }
    return {id, distance};
  }

  /** The buildings whose goods nobody collects, as of the last frame. */
  get waiting(): readonly Mark[] {
    return this.#waiting;
  }

  frame(
    nowMs: number,
    goods: GoodsLayer,
    markers: Markers,
    frustum: THREE.Frustum,
  ): void {
    // A field's look that was being made is ready.
    if (this.art.kit.revision !== this.#artRevision) {
      this.#artRevision = this.art.kit.revision;
      this.update(this.#last);
    }
    this.#waiting.length = 0;
    this.#now = nowMs / 1000;
    // Not seen brought out, or taken up, in time: on the piles as the sim
    // has them.
    for (const [id, burn] of this.#burns) {
      const unfed = burn.drawn && this.#tick - burn.drawnAt > HAUL_MOST;
      if (unfed) settleFeed(burn);
      const late = burn.landed
        ? this.#tick - burn.since > HAUL_MOST
        : burn.down > 0 && this.#tick - burn.endsAt > HAUL_MOST;
      if (!late && !unfed) continue;
      if (late) {
        settle(burn, this.#tick);
        this.#started.set(burn, {at: this.#tick, progress01: burn.progress01});
      }
      const entry = this.#shown.get(id);
      if (entry) this.#lay(entry);
    }
    this.#glow.begin(nowMs, frustum);
    this.#bars.heading = this.heading;
    this.#bars.begin();
    this.art.begin();
    this.art.water.frame(nowMs);
    for (const entry of this.#shown.values()) {
      const {snap: b, floor} = entry;
      const {height, chimney, hearth} = entry.model;
      const f = footprintOf(b);
      const mine = b.owner === this.#viewer;
      // What lies about a rival's building shows only while it is in sight.
      entry.seen = this.#fog.sees(b);
      this.#draw(entry, frustum);
      if (!entry.seen) continue;
      for (const pile of entry.piles) this.#drawPile(pile, goods);
      const cx = f.x + f.side / 2;
      const cz = f.y + f.side / 2;
      // Just over the roof, and narrower than the building: a quiet mark,
      // not a lid.
      this.#at.set(cx, floor + height + BAR_CLEAR, cz);
      this.#bars.add(b, true, this.#at, f.side * 0.6);
      const working = b.status === Status.ok && b.progress01 > 0;
      // Where its hearth's fire burns, on the map.
      const fire = hearth && this.#flue(b, hearth, entry.stance.turn);
      if (chimney && b.state === BuildingState.built) {
        // Asked whether or not it works: a banked fire still glows.
        const door = doorTile(f, b.facing);
        // Just outside the door, leaning in toward it.
        const dx = door.x + 0.5 - cx;
        const dz = door.y + 0.5 - cz;
        const lean = 0.45 / Math.max(1e-6, Math.hypot(dx, dz));
        this.#glow.fire(
          b.id,
          {x: door.x + 0.5 - dx * lean, z: door.y + 0.5 - dz * lean},
          // Warm round the fire itself where it has one, not under the
          // smoke's way out of the roof.
          fire || this.#flue(b, chimney, entry.stance.turn),
          floor,
          working && b.staffed,
        );
      }
      if (chimney) {
        // Asked whether or not it works: a banked fire still trails smoke.
        const lit = working && b.staffed && b.state === BuildingState.built;
        const kind = smokeKindOf(buildingDef(b.type).key);
        const at = this.#flue(b, chimney, entry.stance.turn);
        this.#plumes.chimney(
          b.id,
          at.x,
          floor + chimney.y,
          at.z,
          lit,
          kind,
          entry.stance.turn,
        );
        // And under an open roof, the smoke from the fire up to the flue.
        const inside = insideKindOf(kind);
        if (inside && hearth && fire) {
          this.#plumes.inside(
            b.id,
            fire.x,
            floor + hearth.y,
            fire.z,
            lit,
            inside,
          );
        }
      }
      if (hearth && fire && b.state === BuildingState.built) {
        // Asked whether or not it works: a banked fire still glows.
        this.#flames.hearth(
          b.id,
          hearth,
          {x: fire.x, y: floor + hearth.y, z: fire.z},
          entry.stance.turn,
          working && b.staffed,
          this.#plumes.bellows(b.id),
        );
      }
      if (!mine) continue;
      const marker = markerFor(b);
      if (!marker) continue;
      markers.add(marker, cx, floor + height + 0.15, cz);
      if (marker.tone === 'full') this.#waiting.push(markOf(b));
    }
    this.#drawFalling(frustum);
    this.art.end();
    this.#glow.end();
    this.#bars.end();
  }

  #draw(entry: Shown, frustum: THREE.Frustum): void {
    const {snap: b, floor, model, matrix, tint, jetty} = entry;
    const {art} = this;
    const {height} = model;
    const side = buildingDef(b.type).size;
    this.#sphere.center.set(b.x + side / 2, floor + height / 2, b.y + side / 2);
    const line = entry.stance.jetty ?? entry.stance.pier?.line;
    const reach = (line?.length ?? 0) + (entry.stance.pier?.arm?.length ?? 0);
    this.#sphere.radius = side * 0.75 + height / 2 + SHADOW_ROOM + reach;
    if (!frustum.intersectsSphere(this.#sphere)) return;
    // A site's jetty grows out from the land with the building.
    const built = b.state === BuildingState.site ? b.build01 * reach : Infinity;
    for (const piece of jetty) {
      if (piece.along <= built) art.add(piece.model, piece.matrix, tint);
    }
    const scaffold = art.kit.scaffold(b.type);
    if (b.state === BuildingState.site) {
      // A field being dug is its own model (`#make`): earth, pegs and string
      // on the ground as it is, with no pad and nothing to climb.
      if (entry.dug) {
        art.add(model, matrix, tint);
        return;
      }
      // A stage on piles has no ground yet to stake the banner in.
      if (!entry.stance.stage) art.add(art.kit.stake(side), matrix, tint);
      // The building rises inside its scaffold, which is put up a lift ahead
      // of the walls.
      const reached = height * b.build01;
      if (scaffold) {
        art.addRising(
          `${b.id}:scaffold`,
          scaffold,
          matrix,
          tint,
          floor + reached + LIFT / METRES_PER_TILE,
        );
      }
      if (b.build01 > 0) {
        art.addRising(b.id, model, matrix, tint, floor + reached);
      }
      return;
    }
    art.add(model, matrix, tint);
    if (entry.paddy) art.water.add(matrix, entry.paddy);
    if (b.upgrade === 0) return;
    if (scaffold) {
      art.add(scaffold, matrix, tint);
      return;
    }
    // A field has no scaffold: the work stands on it, and what the upgrade
    // adds rises as it is built.
    const field = art.kit.fieldUpgrade(b.type, b.upgrade);
    if (!field) return;
    if (field.work) art.add(field.work, matrix, tint);
    if (b.build01 > 0) {
      art.addRising(
        `${b.id}:upgrade`,
        field.adds,
        matrix,
        tint,
        floor + field.adds.height * b.build01,
      );
    }
  }

  dispose(): void {
    this.#shown.clear();
    this.#falling.length = 0;
    this.art.dispose();
    this.#glow.dispose();
    this.#bars.dispose();
  }

  #drawPile(pile: PileAt, goods: GoodsLayer): void {
    drawPile(pile, goods, this.#matrix, this.#at, this.#turn, this.#scale);
  }

  /** Where on the map a building's chimney opens, as it stands turned. */
  #flue(
    b: BuildingSnap,
    chimney: {x: number; z: number},
    turn: number,
  ): {x: number; z: number} {
    const side = buildingDef(b.type).size;
    return {
      x:
        b.x +
        side / 2 +
        chimney.x * Math.cos(turn) +
        chimney.z * Math.sin(turn),
      z:
        b.y +
        side / 2 +
        chimney.z * Math.cos(turn) -
        chimney.x * Math.sin(turn),
    };
  }

  #make(
    b: BuildingSnap,
    key: string,
    floor: number,
    stance: Stance,
    paddy: PaddyStage | undefined,
    dug: number | undefined,
  ): Shown {
    const {kit} = this.art;
    const side = buildingDef(b.type).size;
    const {stage} = stance;
    return {
      key,
      snap: b,
      floor,
      stance,
      seen: false,
      piles: [],
      kept: new Map(),
      slots: new Map(),
      paddy,
      dug: dug !== undefined,
      model:
        (dug !== undefined ? kit.dug(b.type, dug) : undefined) ??
        kit.model(b.type, paddy),
      // A site's pad and scaffold turn with it.
      matrix: this.art.placing(
        stage?.x ?? b.x + side / 2,
        floor,
        stage?.z ?? b.y + side / 2,
        stance.turn,
      ),
      tint: new THREE.Color(SEAT_COLOURS[b.owner] ?? WALL),
      jetty: stage
        ? jettyPieces(kit, this.#map, stage, stance.jetty)
        : stance.pier
          ? pierPieces(kit, this.#map, stance.pier)
          : [],
    };
  }
}
