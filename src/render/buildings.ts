/**
 * Everything drawn for the buildings: their models, the goods stacked beside
 * them, smoke from the ones at work, an amber frame round the ones whose
 * goods are not being collected, and a badge over each of the viewer's that
 * has stopped. The models are stand-in shapes until `useArt` brings the art
 * (art/), where there is any.
 */
import * as THREE from 'three';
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
  type Footprint,
  type Facing,
  isTurned,
} from '../sim/footprint.ts';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import type {
  BuildingTypeId as BuildingType,
  EntityId,
  Owner,
} from '../sim/ids/types.ts';
import type {MapView} from '../sim/map.ts';
import type {ArtModel} from './art/buildingKit.ts';
import type {BuildingLayer} from './art/buildingLayer.ts';
import type {ForgeFire} from './art/forgeFire.ts';
import {jettyPieces, pierPieces, type JettyPiece} from './art/jettyPieces.ts';
import {smokeKindOf, type Smoke} from './art/smoke.ts';
import {
  buildingModel,
  scaffoldModel,
  siteModel,
  type Model,
  type PaddyLook,
} from './buildingModels.ts';
import type {Field} from './fieldSpot.ts';
import {FireGlow} from './fireGlow.ts';
import {floorUnder} from './floor.ts';
import {fogged, type Fog} from './fog.ts';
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
  angleTurn,
  doorAxes,
  INPUT_PILE,
  layPile,
  OUTPUT_PILE,
} from './piles.ts';
import type {PileItem, PileShape, PileSpecs} from './piles.ts';
import {addPost, type Posts} from './postSpot.ts';
import {JettyFits, stanceOf, type Stance} from './stances.ts';

/** Of each good in a store, this many stand outside as a sample of it. */
const STORE_SAMPLE = 3;

/** A stand-in's own meshes. */
interface StandIn {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  /** Round a building an upgrade is going into. */
  scaffold: THREE.Mesh | null;
}

/** What the art draws for a building, each frame it is in view. */
interface InArt {
  model: ArtModel;
  matrix: THREE.Matrix4;
  tint: THREE.Color;
  jetty: JettyPiece[];
}

interface Shown {
  key: string;
  snap: BuildingSnap;
  look: {standIn: StandIn} | {art: InArt};
  /** The top over the floor, and where smoke leaves, in tiles. */
  height: number;
  chimney: Model['chimney'];
  /** Where its worker stands at work (art only). */
  post: ArtModel['post'];
  floor: number;
  stance: Stance;
  /** Whether the seat has ever seen it: what was drawn last frame. */
  known: boolean;
  /** Piles, as laid out when the building last changed. */
  piles: PileAt[];
  /** A paddy's field, whose water is drawn apart from its model. */
  paddy?: PaddyLook | undefined;
}

interface PileAt {
  items: PileItem[];
  /** The middle of the pile's first row. */
  x: number;
  z: number;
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

/** From the door along the wall, and out past the wall, in tiles. */
type Place = readonly [sideways: number, beyond: number];

type Places = Record<
  'outputs' | 'quay' | 'inputs' | 'delivered' | 'sample',
  Place
>;

/** Waiting goods stand on the door's tile, off to the right of the way in.
 * Goods in hand, materials and a store's sample stand against the front
 * wall, inside the footprint. */
const STAND_IN_PLACES: Places = {
  outputs: [0.1, 0.4],
  quay: [-1.1, 0.4],
  inputs: [-0.34, -0.14],
  delivered: [0.3, -0.14],
  sample: [1.1, -0.12],
};

/** The art's yards, palisades and props fill their footprints and would hide
 * a pile inside, so all stand just outside the front. */
const ART_PLACES: Places = {
  outputs: [0.2, 0.5],
  quay: [-1.45, 0.4],
  inputs: [-0.65, 0.16],
  delivered: [0.2, 0.24],
  sample: [1.15, 0.16],
};

function pilesOf(b: BuildingSnap, specs?: PileSpecs): PileAt[] {
  const f = footprintOf(b);
  // The piles keep their places about the door as the building turns: laid
  // out by its side, and turned with its walls.
  const side = doorAxes(b.facing);
  const {out, along} = angleAxes(b.angle);
  const door = doorTile(f, b.facing);
  const cx = f.x + f.side / 2;
  const cz = f.y + f.side / 2;
  const piles: PileAt[] = [];
  const add = (
    goods: GoodAmounts,
    shape: PileShape,
    sideways: number,
    forward: number,
  ): void => {
    if (totalGoods(goods) === 0) return;
    piles.push({
      items: layPile(goods, shape, specs),
      x: cx + along[0] * sideways + out[0] * forward,
      z: cz + along[1] * sideways + out[1] * forward,
      along,
      out,
    });
  };
  const doorSideways =
    (door.x + 0.5 - cx) * side.along[0] + (door.y + 0.5 - cz) * side.along[1];
  // Where each pile stands: along the wall from the door, and out from the
  // building's middle. The specs come with the art (`useArt`).
  const places = specs ? ART_PLACES : STAND_IN_PLACES;
  const at = (
    goods: GoodAmounts,
    shape: PileShape,
    [sideways, beyond]: Place,
  ): void => add(goods, shape, doorSideways + sideways, f.side / 2 + beyond);
  at(b.outputs, OUTPUT_PILE, places.outputs);
  // What waits for a boat stands apart: carriers leave it where it is.
  at(b.quay, OUTPUT_PILE, places.quay);
  at(b.inputs, INPUT_PILE, places.inputs);
  if (b.state === BuildingState.site || b.upgrade !== 0) {
    at(delivered(b), INPUT_PILE, places.delivered);
  } else if (totalGoods(b.stock) > 0) {
    at(sample(b.stock), OUTPUT_PILE, places.sample);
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

/** How wide a frame's bars are, in tiles. */
const FRAME_BAR = 0.09;
/** Room round a building's sphere for the shadow it throws into view. */
const SHADOW_ROOM = 2;

export {floorUnder};

export class Buildings {
  readonly group = new THREE.Group();
  #map: MapView;
  #fog: Fog;
  #viewer: Owner;
  #material: THREE.Material;
  #shown = new Map<EntityId, Shown>();
  /** The sim's tick as last told: the time of year, for the fields. */
  #tick = 0;
  #fits = new JettyFits();
  #decks: Deck[] = [];
  #piers: Pier[] = [];
  #frames: Instances;
  #smoke: Instances;
  /** Firelight at the workshops that burn (fireGlow.ts). */
  #glow: FireGlow;
  #art: BuildingLayer | null = null;
  /** The room each good takes: the stand-ins' until the art's. */
  #specs: PileSpecs | undefined;
  /** The art's smoke, in place of the stand-in puffs, and the fire in its
   * hearths. */
  #plumes: Smoke | null = null;
  #flames: ForgeFire | null = null;
  /** The art kit's, when the buildings were last made from it. */
  #artRevision = 0;
  #last: ReadonlyMap<EntityId, BuildingSnap> = new Map();
  #sphere = new THREE.Sphere();
  /** The built paddies, kept up to date in place, for the farmers drawn in
   * them (fieldSpot.ts). */
  readonly fields: Field[] = [];
  /** Where each building's worker stands at work, by door tile. */
  readonly posts: Posts = new Map();
  #matrix = new THREE.Matrix4();
  #at = new THREE.Vector3();
  #turn = new THREE.Quaternion();
  #scale = new THREE.Vector3();

  /** Draw for another seat (a replay). */
  watch(viewer: Owner): void {
    this.#viewer = viewer;
  }

  constructor(map: MapView, fog: Fog, viewer: Owner) {
    this.#map = map;
    this.#fog = fog;
    this.#viewer = viewer;
    this.#material = fogged(
      new THREE.MeshLambertMaterial({vertexColors: true}),
      fog,
    );
    // One bar, a tile long; four of them make a frame of any size.
    this.#frames = new Instances(
      new THREE.BoxGeometry(1, 0.05, 1),
      new THREE.MeshBasicMaterial({color: FULL_FRAME, toneMapped: false}),
      {shadows: false},
    );
    this.#smoke = new Instances(
      new THREE.IcosahedronGeometry(0.12, 0),
      fogged(
        new THREE.MeshLambertMaterial({
          color: 0xcfccc4,
          transparent: true,
          opacity: 0.7,
          depthWrite: false,
        }),
        fog,
      ),
      {shadows: false},
    );
    this.#glow = new FireGlow(fog);
    this.group.add(this.#frames.object, this.#smoke.object, this.#glow.mesh);
  }

  /** Note the time. True if the fields are due a new look, for which
   * `update` must be called. */
  setTime(tick: number): boolean {
    const due = fieldCalendar(tick) !== fieldCalendar(this.#tick);
    this.#tick = tick;
    return due;
  }

  /** Chimneys smoke into the art's smoke, and hearths burn in its fire,
   * whose owner begins and ends them round `frame`. */
  useSmoke(smoke: Smoke, fire: ForgeFire): void {
    this.#plumes = smoke;
    this.#flames = fire;
  }

  /** Draw the buildings with their art from now on, and lay the piles out
   * for goods the size `piles` says. */
  useArt(art: BuildingLayer, piles: PileSpecs): void {
    this.#specs = piles;
    for (const entry of this.#shown.values()) this.#remove(entry);
    this.#shown.clear();
    this.#art = art;
    this.#artRevision = art.kit.revision;
    this.group.add(art.group);
    this.update(this.#last);
  }

  /** The art's layer, once there is one: the ghost is drawn from it. */
  get art(): BuildingLayer | null {
    return this.#art;
  }

  update(buildings: ReadonlyMap<EntityId, BuildingSnap>): void {
    this.#last = buildings;
    this.fields.length = 0;
    this.posts.clear();
    for (const [id, entry] of this.#shown) {
      if (buildings.has(id)) continue;
      this.#remove(entry);
      this.#shown.delete(id);
    }
    const stances = this.#fits.stances(this.#map, buildings);
    for (const [id, b] of buildings) {
      const stance = stances.get(id) ?? stanceOf(this.#map, b);
      // A stage has its own height; the stand-ins know of none.
      const staged = this.#art ? stance.stage : null;
      const floor =
        staged?.level ??
        floorUnder(
          this.#map,
          footprintOf(b),
          this.#art !== null,
          FIELDS.has(b.type),
        );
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
        if (entry) this.#remove(entry);
        entry = this.#make(b, key, floor, stance, paddy);
        this.#shown.set(id, entry);
      }
      entry.snap = b;
      entry.piles = pilesOf(b, this.#specs);
      if (entry.post && b.state === BuildingState.built) {
        addPost(this.posts, {
          x: b.x,
          y: b.y,
          side: buildingDef(b.type).size,
          facing: b.facing,
          floor,
          turn: stance.turn,
          worker: buildingDef(b.type).worker,
          marks: entry.post,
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
        });
      }
    }
    this.#decks = this.#art ? decksOf(this.#shown) : [];
    this.#piers = [];
    for (const {snap, stance} of this.#shown.values()) {
      if (this.#art && stance.pier && snap.state === BuildingState.built) {
        this.#piers.push(stance.pier);
      }
    }
  }

  /** The jetties of the built fisheries in view, where they are drawn: only
   * the art has them. */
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
    for (const [key, {snap, known, height, floor, stance}] of this.#shown) {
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
      bodyBox(snap.x, snap.y, side, floor, height, box3);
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
    if (this.#art && this.#art.kit.revision !== this.#artRevision) {
      this.#artRevision = this.#art.kit.revision;
      this.update(this.#last);
    }
    this.#frames.begin();
    this.#smoke.begin();
    this.#glow.begin(nowMs, frustum);
    this.#art?.begin();
    this.#art?.water.frame(nowMs);
    for (const entry of this.#shown.values()) {
      const {snap: b, floor, height, chimney} = entry;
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
      this.#draw(entry, frustum);
      if (!seen) continue;
      for (const pile of entry.piles) this.#drawPile(pile, f, floor, goods);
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
      if (chimney && this.#plumes) {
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
      } else if (chimney && working) {
        const at = this.#flue(b, chimney, entry.stance.turn);
        this.#drawSmoke(b.id, at, floor + chimney.y, nowMs);
      }
      const hearth = 'art' in entry.look ? entry.look.art.model.hearth : null;
      if (hearth && this.#flames && b.state === BuildingState.built) {
        // Asked whether or not it works: a banked fire still glows.
        const at = this.#flue(b, hearth, entry.stance.turn);
        this.#flames.hearth(
          b.id,
          hearth,
          {x: at.x, y: floor + hearth.y, z: at.z},
          entry.stance.turn,
          working && b.staffed,
          this.#plumes?.bellows(b.id) ?? 0,
        );
      }
      if (!mine) continue;
      const marker = markerFor(b);
      if (!marker) continue;
      markers.add(marker, cx, floor + height + 0.15, cz);
      if (marker.tone === 'full') this.#drawFullFrame(b, floor, nowMs);
    }
    this.#art?.end();
    this.#frames.end();
    this.#smoke.end();
    this.#glow.end();
  }

  #draw(entry: Shown, frustum: THREE.Frustum): void {
    const {look, known, snap: b, floor, height} = entry;
    if ('standIn' in look) {
      look.standIn.mesh.visible = known;
      if (look.standIn.scaffold) look.standIn.scaffold.visible = known;
      return;
    }
    if (!known) return;
    const art = this.#art!;
    const side = buildingDef(b.type).size;
    this.#sphere.center.set(b.x + side / 2, floor + height / 2, b.y + side / 2);
    const line = entry.stance.jetty ?? entry.stance.pier?.line;
    const reach = (line?.length ?? 0) + (entry.stance.pier?.arm?.length ?? 0);
    this.#sphere.radius = side * 0.75 + height / 2 + SHADOW_ROOM + reach;
    if (!frustum.intersectsSphere(this.#sphere)) return;
    const {model, matrix, tint, jetty} = look.art;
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
    for (const entry of this.#shown.values()) this.#remove(entry);
    this.#shown.clear();
    this.#art?.dispose();
    this.#material.dispose();
    this.#frames.dispose();
    this.#smoke.dispose();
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

  #drawPile(
    pile: PileAt,
    f: Footprint,
    floor: number,
    goods: GoodsLayer,
  ): void {
    const {along, out} = pile;
    // A good's long side lies along the wall.
    this.#turn.setFromAxisAngle(
      THREE.Object3D.DEFAULT_UP,
      Math.atan2(-along[1], along[0]),
    );
    this.#scale.setScalar(1);
    // One inside the walls stands on the floor, where that is raised.
    const half = f.side / 2;
    const dx = pile.x - f.x - half;
    const dz = pile.z - f.y - half;
    const inside =
      Math.abs(dx * along[0] + dz * along[1]) < half &&
      Math.abs(dx * out[0] + dz * out[1]) < half;
    const under = heightAt(this.#map, pile.x, pile.z);
    const ground = this.#art && inside ? Math.max(under, floor) : under;
    for (const item of pile.items) {
      this.#at.set(
        pile.x + along[0] * item.along + out[0] * item.out,
        ground + 0.02 + item.level * goods.pile(item.good).step,
        pile.z + along[1] * item.along + out[1] * item.out,
      );
      goods.add(
        item.good,
        this.#matrix.compose(this.#at, this.#turn, this.#scale),
      );
    }
  }

  #drawSmoke(
    id: EntityId,
    from: {x: number; z: number},
    height: number,
    nowMs: number,
  ): void {
    this.#turn.identity();
    for (let i = 0; i < 4; i++) {
      const age = (nowMs / 2600 + i / 4 + (id % 7) / 7) % 1;
      this.#scale.setScalar(0.5 + age * 1.5);
      this.#at.set(from.x + age * 0.45, height + age * 1.3, from.z);
      this.#smoke.add(this.#matrix.compose(this.#at, this.#turn, this.#scale));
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
    paddy: PaddyLook | undefined,
  ): Shown {
    const shown = {
      key,
      snap: b,
      floor,
      stance,
      known: false,
      piles: [],
      paddy,
    };
    if (this.#art) {
      const model = this.#art.kit.model(b.type, paddy);
      const side = buildingDef(b.type).size;
      const {stage} = stance;
      const placed = (turn: number): THREE.Matrix4 =>
        this.#art!.placing(
          stage?.x ?? b.x + side / 2,
          floor,
          stage?.z ?? b.y + side / 2,
          turn,
        );
      // A site's pad and scaffold turn with it.
      const matrix = placed(stance.turn);
      const jetty = stage
        ? jettyPieces(this.#art.kit, this.#map, stage, stance.jetty)
        : stance.pier
          ? pierPieces(this.#art.kit, this.#map, stance.pier)
          : [];
      const tint = new THREE.Color(SEAT_COLOURS[b.owner] ?? WALL);
      return {
        ...shown,
        look: {art: {model, matrix, tint, jetty}},
        height: model.height,
        chimney: model.chimney,
        post: model.post ?? null,
      };
    }
    const colour = SEAT_COLOURS[b.owner] ?? WALL;
    const model =
      b.state === BuildingState.site
        ? siteModel(b.type, colour, b.build01)
        : buildingModel(b.type, colour, paddy);
    const mesh = new THREE.Mesh(model.geometry, this.#material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const side = buildingDef(b.type).size;
    mesh.position.set(b.x + side / 2, floor, b.y + side / 2);
    mesh.rotation.y = stance.turn;
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    return {
      ...shown,
      look: {
        standIn: {
          mesh,
          geometry: model.geometry,
          scaffold: this.#scaffold(b, floor),
        },
      },
      height: model.height,
      chimney: model.chimney,
      post: null,
    };
  }

  #scaffold(b: BuildingSnap, floor: number): THREE.Mesh | null {
    if (b.state !== BuildingState.built || b.upgrade === 0) return null;
    const f = footprintOf(b);
    const mesh = new THREE.Mesh(scaffoldModel(f.side), this.#material);
    mesh.castShadow = true;
    mesh.position.set(f.x + f.side / 2, floor, f.y + f.side / 2);
    mesh.rotation.y = angleTurn(b.angle);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    return mesh;
  }

  #remove(entry: Shown): void {
    if (!('standIn' in entry.look)) return;
    const {mesh, geometry, scaffold} = entry.look.standIn;
    this.group.remove(mesh);
    geometry.dispose();
    if (scaffold) {
      this.group.remove(scaffold);
      scaffold.geometry.dispose();
    }
  }
}

/** The buildings whose art is a field laid on the ground. */
const FIELDS: ReadonlySet<BuildingType> = new Set<BuildingType>([
  BuildingTypeId.ricePaddy,
  BuildingTypeId.teaPlantation,
]);
