/**
 * Everything drawn for the buildings: their models, the goods stacked beside
 * them, smoke from the ones at work, an amber frame round the ones whose
 * goods are not being collected, and a badge over each of the viewer's that
 * has stopped.
 */
import * as THREE from 'three';
import type {PaddyStage} from '../../tools/art/designs/buildings/ricePaddy.ts';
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
import {
  doorTile,
  footprintOf,
  forEachFootprintTile,
  type Facing,
  isTurned,
} from '../sim/footprint.ts';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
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
import type {ForgeFire} from './art/forgeFire.ts';
import {jettyPieces, pierPieces, type JettyPiece} from './art/jettyPieces.ts';
import {smokeKindOf, type Smoke} from './art/smoke.ts';
import type {Field} from './fieldSpot.ts';
import {FireGlow} from './fireGlow.ts';
import {floorUnder} from './floor.ts';
import type {Fog} from './fog.ts';
import type {GoodsLayer} from './goodsLayer.ts';
import {heightAt, WATER_SURFACE} from './heights.ts';
import {Instances} from './instances.ts';
import {JETTY_WIDTH, onJetty, type Jetty} from './jetty.ts';
import type {Deck} from './jettyWalk.ts';
import {markerFor} from './markerChoice.ts';
import type {Markers} from './markers.ts';
import {fieldCalendar, paddyLook} from './paddyLook.ts';
import {FULL_FRAME, WALL} from './palette.ts';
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
import {REACH, standSide, type PileSlot, type Piles} from './pileSlot.ts';
import {addPost, type Posts} from './postSpot.ts';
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
  /** Whether the seat has ever seen it, and sees it now: what was drawn
   * last frame. */
  known: boolean;
  seen: boolean;
  /** Piles, as laid out when the building or what is in them last
   * changed. */
  piles: PileAt[];
  /** The places in them asked for since, by pile, good and place. */
  slots: Map<number, Laid | null>;
  /** A paddy's field, whose water is drawn apart from its model. */
  paddy?: PaddyStage | undefined;
}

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

/** Half the room somebody takes up standing, in tiles. */
const BODY = 0.05;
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
  adjust: Adjust | null,
  groundAt: (b: BuildingSnap, x: number, z: number) => number,
): PileAt[] {
  const piles: PileAt[] = [];
  for (const pile of PILES) {
    const {kind, place, shape} = pile;
    const goods = adjust ? adjust(kind, pile.goods(b)) : pile.goods(b);
    if (totalGoods(goods) === 0) continue;
    const at = placeOf(b, place);
    piles.push({
      kind,
      goods,
      items: layPile(shownIn(kind, goods), shape, specs),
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

/** How wide a frame's bars are, in tiles. */
const FRAME_BAR = 0.09;
/** Room round a building's sphere for the shadow it throws into view. */
const SHADOW_ROOM = 2;

export class Buildings implements Piles {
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
  #frames: Instances;
  /** Firelight at the workshops that burn (fireGlow.ts). */
  #glow: FireGlow;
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
  /** Each building by its door tile, for whoever comes to its piles. */
  #doors = new Map<number, Shown>();
  /** What the view has seen change hands that the buildings, as last told,
   * do not have yet. */
  #corrections: Correction[] = [];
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
    {piles, smoke, fire}: {piles: PileSpecs; smoke: Smoke; fire: ForgeFire},
  ) {
    this.#map = map;
    this.#fog = fog;
    this.#viewer = viewer;
    this.art = art;
    this.#specs = piles;
    this.#plumes = smoke;
    this.#flames = fire;
    this.#artRevision = art.kit.revision;
    // One bar, a tile long; four of them make a frame of any size.
    this.#frames = new Instances(
      new THREE.BoxGeometry(1, 0.05, 1),
      new THREE.MeshBasicMaterial({color: FULL_FRAME, toneMapped: false}),
      {shadows: false},
    );
    this.#glow = new FireGlow(fog);
    this.group.add(art.group, this.#frames.object, this.#glow.mesh);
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
    const adjust: Adjust | null = this.#corrections.some(
      c => c.building === snap.id,
    )
      ? (kind, goods) => {
          let out = goods;
          for (const c of this.#corrections) {
            if (c.building !== snap.id || c.pile !== kind) continue;
            if (out === goods) out = {...goods};
            out[c.good] = Math.max(0, goodCount(out, c.good) + c.delta);
          }
          return out;
        }
      : null;
    entry.piles = pilesOf(snap, this.#specs, adjust, (b, x, z) =>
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
    out: PileSlot,
  ): boolean {
    const entry = this.#doors.get(tileKey(doorX, doorY));
    if (!entry?.seen) return false;
    const {snap: b, floor} = entry;
    const kind = PILES.find(p => p.kind === pile);
    if (!kind) return false;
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
        const items = layPile(shownIn(pile, goods), kind.shape, this.#specs);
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
      const side = standSide(
        ax,
        az,
        ox,
        oz,
        laid.near,
        laid.far,
        out.x - fromX,
        out.z - fromZ,
      );
      if (side !== 0) {
        out.standX = out.x + side * ax * REACH;
        out.standZ = out.z + side * az * REACH;
        out.heading = Math.atan2(-side * ax, -side * az);
      } else {
        // Clear of what is too deep to reach the middle of: a horse.
        const off = Math.max(REACH, spec.depth / 2 + BODY);
        out.standX = out.x + ox * off;
        out.standZ = out.z + oz * off;
        out.heading = Math.atan2(-ox, -oz);
      }
      return true;
    }
    // In at the door.
    const door = placeOf(b, [0, -DOORWAY_IN]);
    out.x = door.x;
    out.y = Math.max(floor, heightAt(this.#map, door.x, door.z)) + DOORWAY_UP;
    out.z = door.z;
    out.turn = Math.atan2(-door.along[1], door.along[0]);
    out.standX = out.x + ox * REACH;
    out.standZ = out.z + oz * REACH;
    out.heading = Math.atan2(-ox, -oz);
    return true;
  }

  update(buildings: ReadonlyMap<EntityId, BuildingSnap>): void {
    this.#last = buildings;
    this.fields.length = 0;
    this.posts.clear();
    this.#doors.clear();
    for (const id of this.#shown.keys()) {
      if (!buildings.has(id)) this.#shown.delete(id);
    }
    const stances = this.#fits.stances(this.#map, buildings);
    for (const [id, b] of buildings) {
      const stance = stances.get(id) ?? stanceOf(this.#map, b);
      // A stage has its own height.
      const staged = stance.stage;
      const floor =
        staged?.level ??
        floorUnder(this.#map, footprintOf(b), FIELDS.has(b.type));
      const site = b.state === BuildingState.site;
      const paddy =
        !site && b.type === BuildingTypeId.ricePaddy
          ? paddyLook(b, this.#tick)
          : undefined;
      // Only what the model is made from; remade when any of it changes.
      const key = [
        b.type,
        b.owner,
        b.state,
        site ? Math.round(b.build01 * 8) : 0,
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
      if (entry?.key !== key) {
        entry = this.#make(b, key, floor, stance, paddy);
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
        });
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
    for (const [key, {snap, known, model, floor, stance}] of this.#shown) {
      if (!known) continue;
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
    this.#frames.begin();
    this.#glow.begin(nowMs, frustum);
    this.art.begin();
    this.art.water.frame(nowMs);
    for (const entry of this.#shown.values()) {
      const {snap: b, floor} = entry;
      const {height, chimney, hearth} = entry.model;
      const f = footprintOf(b);
      const mine = b.owner === this.#viewer;
      // A rival's building is remembered once seen, but not what lies
      // about it now.
      let seen = mine;
      let known = mine;
      if (!mine) {
        forEachFootprintTile(f, (x, y) => {
          seen ||= this.#fog.canSee(x, y);
          known ||= this.#fog.hasSeen(x, y);
        });
      }
      entry.known = known;
      entry.seen = seen;
      this.#draw(entry, frustum);
      if (!seen) continue;
      for (const pile of entry.piles) this.#drawPile(pile, goods);
      const cx = f.x + f.side / 2;
      const cz = f.y + f.side / 2;
      const working = b.status === Status.ok && b.progress01 > 0;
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
          this.#flue(b, chimney, entry.stance.turn),
          floor,
          working && b.staffed,
        );
      }
      if (chimney) {
        // Asked whether or not it works: a banked fire still trails smoke.
        const lit = working && b.staffed && b.state === BuildingState.built;
        const at = this.#flue(b, chimney, entry.stance.turn);
        this.#plumes.chimney(
          b.id,
          at.x,
          floor + chimney.y,
          at.z,
          lit,
          smokeKindOf(buildingDef(b.type).key),
        );
      }
      if (hearth && b.state === BuildingState.built) {
        // Asked whether or not it works: a banked fire still glows.
        const at = this.#flue(b, hearth, entry.stance.turn);
        this.#flames.hearth(
          b.id,
          hearth,
          {x: at.x, y: floor + hearth.y, z: at.z},
          entry.stance.turn,
          working && b.staffed,
          this.#plumes.bellows(b.id),
        );
      }
      if (!mine) continue;
      const marker = markerFor(b);
      if (!marker) continue;
      markers.add(marker, cx, floor + height + 0.15, cz);
      if (marker.tone === 'full') this.#drawFullFrame(b, floor, nowMs);
    }
    this.art.end();
    this.#frames.end();
    this.#glow.end();
  }

  #draw(entry: Shown, frustum: THREE.Frustum): void {
    const {known, snap: b, floor, model, matrix, tint, jetty} = entry;
    if (!known) return;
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
    if (b.state === BuildingState.site) {
      // A stage on piles has no pad of earth under it, nor has a harbour,
      // which stands on the ground as it is.
      if (!entry.stance.stage && b.type !== BuildingTypeId.harbour) {
        art.add(art.kit.pad(side), matrix, tint);
      }
      art.add(art.kit.scaffold(side), matrix, tint);
      // The building rises inside its scaffold.
      if (b.build01 > 0) {
        art.addRising(b.id, model, matrix, tint, floor + height * b.build01);
      }
      return;
    }
    art.add(model, matrix, tint);
    if (entry.paddy) art.water.add(matrix, entry.paddy);
    if (b.upgrade !== 0) art.add(art.kit.scaffold(side), matrix, tint);
  }

  dispose(): void {
    this.#shown.clear();
    this.art.dispose();
    this.#frames.dispose();
    this.#glow.dispose();
  }

  /** One pulsing frame round the building and the door's tile, where the
   * goods nobody takes are standing. */
  #drawFullFrame(b: BuildingSnap, floor: number, nowMs: number): void {
    const {side} = footprintOf(b);
    const {out, along} = angleAxes(b.angle);
    const pulse = 0.12 * (1 + Math.sin(nowMs / 260));
    const wide = side + 0.2 + pulse;
    const deep = side + 1.2 + pulse;
    const x = b.x + side / 2 + out[0] * 0.5;
    const z = b.y + side / 2 + out[1] * 0.5;
    this.#turn.setFromAxisAngle(
      THREE.Object3D.DEFAULT_UP,
      Math.atan2(-along[1], along[0]),
    );
    // Two bars along the wall, then two from front to back.
    for (const sign of [-0.5, 0.5]) {
      for (const lengthwise of [true, false]) {
        const [ax, az] = lengthwise ? out : along;
        const reach = (lengthwise ? deep : wide) * sign;
        this.#at.set(x + ax * reach, floor + 0.08, z + az * reach);
        this.#scale.set(
          lengthwise ? wide + FRAME_BAR : FRAME_BAR,
          1,
          lengthwise ? FRAME_BAR : deep + FRAME_BAR,
        );
        this.#frames.add(
          this.#matrix.compose(this.#at, this.#turn, this.#scale),
        );
      }
    }
  }

  #drawPile(pile: PileAt, goods: GoodsLayer): void {
    const {along, out} = pile;
    // A good's long side lies along the wall.
    this.#turn.setFromAxisAngle(
      THREE.Object3D.DEFAULT_UP,
      Math.atan2(-along[1], along[0]),
    );
    this.#scale.setScalar(1);
    for (const item of pile.items) {
      this.#at.set(
        pile.x + along[0] * item.along + out[0] * item.out,
        pile.ground + PILE_CLEAR + item.level * goods.pile(item.good).step,
        pile.z + along[1] * item.along + out[1] * item.out,
      );
      goods.add(
        item.good,
        this.#matrix.compose(this.#at, this.#turn, this.#scale),
      );
    }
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
  ): Shown {
    const {kit} = this.art;
    const side = buildingDef(b.type).size;
    const {stage} = stance;
    return {
      key,
      snap: b,
      floor,
      stance,
      known: false,
      seen: false,
      piles: [],
      slots: new Map(),
      paddy,
      model: kit.model(b.type, paddy),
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

/** The buildings whose art is a field laid on the ground. */
const FIELDS: ReadonlySet<BuildingType> = new Set<BuildingType>([
  BuildingTypeId.ricePaddy,
  BuildingTypeId.teaPlantation,
]);
