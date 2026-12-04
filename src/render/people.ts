/**
 * Everyone on the map: box people drawn as instanced walkers (walker/), what
 * they carry on their backs, soldiers' arms, pack horses, mounts and boats.
 * Positions are interpolated between the two newest publishes. What to play
 * comes from the unit's action and whether it moved; a walk's phase comes
 * from the distance covered, so that feet keep pace at any speed. The box
 * people are stand-ins until `useArt` brings the art (art/).
 */
import * as THREE from 'three';
import type {BoatCargo} from '../protocol/messages.ts';
import {
  AUX_FIELDS,
  AUX_STRIDE,
  FLAG_ABILITY,
  FLAG_COOLING,
  MAX_UNITS,
  PUBLISH_INTERVAL_MS,
  type SabReader,
} from '../protocol/sabLayout.ts';
import {SEAT_COLOURS} from '../shared/seatColours.ts';
import {NO_GOOD, type GoodAmounts} from '../sim/defs/goods.ts';
import {unitDef} from '../sim/defs/units.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import * as Job from '../sim/ids/professionIdEnum.ts';
import type {
  EntityId,
  GoodId,
  Owner,
  ProfessionId,
  UnitTypeId as Kind,
} from '../sim/ids/types.ts';
import * as UnitAction from '../sim/ids/unitActionEnum.ts';
import * as Order from '../sim/ids/unitOrderEnum.ts';
import * as UnitTypeId from '../sim/ids/unitTypeIdEnum.ts';
import type {MapView} from '../sim/map.ts';
import type {PeopleLayer} from './art/peopleLayer.ts';
import {
  boneIndex,
  buildBoxPerson,
  RIG_SCALE,
  type ClipName,
} from './boxPerson.ts';
import {PITCH} from './camera.ts';
import {fieldAt, fieldSpot, type Field, type FieldSpot} from './fieldSpot.ts';
import {fishingSpot, type FishingSpot} from './fishingSpot.ts';
import {fogged, type Fog} from './fog.ts';
import {Footprints} from './footprints.ts';
import {box, merge, paint} from './geometry.ts';
import type {GoodsLayer} from './goodsLayer.ts';
import {heightAt, WATER_SURFACE} from './heights.ts';
import {Instances} from './instances.ts';
import {
  castingSpot,
  deckFor,
  nextStep,
  onDeck,
  type Deck,
} from './jettyWalk.ts';
import {SELECTION, WALL} from './palette.ts';
import {follow, turnToward, type Follow, type Turning} from './peopleMotion.ts';
import {pierAt, type Pier} from './pier.ts';
import {postAt, postSpot, type PostSpot, type Posts} from './postSpot.ts';
import {
  LOOK_CLOCK,
  makeRingTexture,
  RING_SIZE,
  RING_SWELL,
} from './selectionLook.ts';
import {bakeBones, boneMatrixAt, frameAt} from './walker/bakeBones.ts';
import type {BakedClip} from './walker/bakeBones.ts';
import {WalkerCrowd} from './walker/walkerCrowd.ts';

const kindAt = AUX_FIELDS.indexOf('kind');
const orderAt = AUX_FIELDS.indexOf('order');
const ownerAt = AUX_FIELDS.indexOf('owner');
const actionAt = AUX_FIELDS.indexOf('action');
const goodAt = AUX_FIELDS.indexOf('carryGood');
const countAt = AUX_FIELDS.indexOf('carryCount');
const facingAt = AUX_FIELDS.indexOf('facing');
const targetAt = AUX_FIELDS.indexOf('targetDist');
const healthAt = AUX_FIELDS.indexOf('hpPct');
const professionAt = AUX_FIELDS.indexOf('profession');
const flagsAt = AUX_FIELDS.indexOf('flags');

/** The bar over a wounded unit, in tiles, and its height over the ground
 * for someone on foot. */
const BAR_WIDE = 0.55;
const BAR_HIGH = 0.075;
const BAR_UP = 1.05;
/** The fill's colour, by how much is left: plenty, half, little. */
const HEALTH = [0xd9432f, 0xe8b13a, 0x7fc34a].map(c => new THREE.Color(c));
const BAR_BACK = new THREE.Color(0x15110d);

/** Tiles walked in one cycle of the stand-ins' walk. */
const STRIDE = 0.75;
/** Tiles a second over which someone on the move is drawn walking, and
 * under which it stops: apart, so that one slowing to a stop does not flick
 * between the two. */
const START_MOVING = 0.12;
const STOP_MOVING = 0.06;
/** Seconds over which the way somebody is drawn going is averaged, which
 * takes out the frame-to-frame wobble that would shake its heading. */
const STEADY = 0.06;
/** Tiles in a frame past which a drawn move is a jump, not a step. */
const JUMP = 1;
/** Tiles a second a fisher steps from where the sim stopped it to the water's
 * edge. While the sim walks it, what is left of that step is made up at this
 * share of the walk's own pace, so that it does not lurch off, and still
 * keeps up on a faster game. */
const SHORE_PACE = 1.1;
const SHORE_CATCH_UP = 0.4;
/** Seconds a change of clip takes. */
const FADE = 0.2;
/** The most goods drawn on one back; a pack horse carries three. */
const MOST_ON_BACK = 3;
/** Where a load hangs, in the rig's bind space. */
const LOAD_Y = 1.12;
const LOAD_Z = -0.3;

interface Motion extends Turning {
  /** Where the sim's place is drawn, with its corners rounded. */
  path: Follow;
  /** Where it was drawn last frame, all told, and the way it went since,
   * averaged, in tiles a second. */
  drawnX: number;
  drawnZ: number;
  goX: number;
  goZ: number;
  moving: boolean;
  speed: number;
  /** Cycles into the clip. */
  phase: number;
  clip: ClipName;
  /** The clip being left, its row, and how much of it remains. */
  fadeRow: number;
  fade: number;
  row: number;
  seen: number;
  /** How far from the sim's place a fisher is drawn, towards the water. */
  offX: number;
  offZ: number;
  /** The jetty a fisher is on, or making for. */
  deck: Deck | null;
}

export interface DrawnUnit {
  id: EntityId;
  x: number;
  /** Height of its middle over zero, and its map y. */
  y: number;
  z: number;
}

/** A horse's back is this high, in tiles. */
const HORSE_BACK = 0.55;

function horseGeometry(): THREE.BufferGeometry {
  // A pale bay, round in the barrel with a raised neck and a dark mane and
  // tail: from above, boxes alone read as a bench.
  const coat = 0xc9955f;
  const dark = 0x2c1d14;
  const legs = [-0.09, 0.09].flatMap(x =>
    [-0.22, 0.2].map(z => box(dark, 0.06, 0.32, 0.06, x, 0, z)),
  );
  const slope = (
    colour: number,
    w: number,
    h: number,
    d: number,
    y: number,
    z: number,
    tilt: number,
  ): THREE.BufferGeometry =>
    paint(new THREE.BoxGeometry(w, h, d), colour)
      .rotateX(tilt)
      .translate(0, y, z);
  return merge([
    paint(new THREE.IcosahedronGeometry(1, 1), coat)
      .scale(0.18, 0.17, 0.4)
      .translate(0, 0.42, -0.02),
    slope(coat, 0.13, 0.36, 0.14, 0.62, 0.34, 0.65),
    slope(coat, 0.12, 0.12, 0.28, 0.76, 0.51, 0.35),
    slope(dark, 0.05, 0.38, 0.06, 0.66, 0.27, 0.65),
    slope(0xf4ead8, 0.05, 0.02, 0.2, 0.83, 0.52, 0.35),
    box(dark, 0.035, 0.09, 0.035, -0.045, 0.8, 0.42),
    box(dark, 0.035, 0.09, 0.035, 0.045, 0.8, 0.42),
    slope(dark, 0.09, 0.34, 0.09, 0.36, -0.44, 0.45),
    ...legs,
  ]);
}

function boatGeometry(): THREE.BufferGeometry {
  return merge([
    box(0x6a4a2e, 0.7, 0.18, 1.5, 0, 0, 0),
    box(0x4d3624, 0.5, 0.2, 0.4, 0, 0, 0.8),
    box(0x4d3624, 0.06, 1.0, 0.06, 0, 0.18, 0.1),
    box(0xe9e0c4, 0.7, 0.55, 0.03, 0, 0.55, 0.14),
  ]);
}

/** The wooden frame a load is tied to, in the rig's bind space. */
function frameGeometry(): THREE.BufferGeometry {
  const wood = 0x8a6238;
  return merge([
    box(wood, 0.05, 0.66, 0.05, -0.17, LOAD_Y - 0.12, -0.17),
    box(wood, 0.05, 0.66, 0.05, 0.17, LOAD_Y - 0.12, -0.17),
    box(wood, 0.42, 0.05, 0.05, 0, LOAD_Y - 0.06, -0.17),
    box(wood, 0.38, 0.05, 0.34, 0, LOAD_Y - 0.1, -0.31),
  ]);
}

export class People {
  readonly group = new THREE.Group();
  /** Where each living unit in view was drawn last frame, for picking. */
  readonly drawn: DrawnUnit[] = [];
  /** How many people the last frame drew, for the test scene's readout. */
  count = 0;
  /** The jetties fishers walk out on. */
  #decks: () => readonly Deck[];
  /** The piers boats moor at. */
  #piers: () => readonly Pier[];
  #map: MapView;
  #fog: Fog;
  #viewer: Owner;
  #civilians: WalkerCrowd;
  #soldiers: WalkerCrowd;
  #bake;
  #clips: Record<ClipName, BakedClip>;
  #chest = boneIndex('chest');
  #hand = boneIndex('handR');
  #frames: Instances;
  #horses: Instances;
  #boats: Instances;
  #rings: Instances;
  #bars: Instances;
  /** The prints of those who walk. */
  readonly prints: Footprints;
  #art: PeopleLayer | null = null;
  #motion = new Map<EntityId, Motion>();
  #cargo = new Map<EntityId, GoodAmounts>();
  #selected = new Set<EntityId>();
  #lastNow = 0;
  #tick = 0;
  #tints: THREE.Color[] = [];
  /** The paddies, so that a farmer at work is drawn out in the field. */
  #fields: readonly Field[] = [];
  /** The buildings' work places, so that a worker at its post is drawn in. */
  #posts: Posts = new Map();

  /** Draw for another seat (a replay). */
  watch(viewer: Owner): void {
    this.#viewer = viewer;
  }

  constructor(
    map: MapView,
    fog: Fog,
    viewer: Owner,
    decks: () => readonly Deck[] = () => [],
    piers: () => readonly Pier[] = () => [],
  ) {
    this.#decks = decks;
    this.#piers = piers;
    this.#map = map;
    this.#fog = fog;
    this.#viewer = viewer;
    this.prints = new Footprints(map, fog);
    const person = buildBoxPerson();
    this.#bake = bakeBones(person.root, person.skeleton, person.clips);
    const crowd = (geometry: THREE.BufferGeometry): WalkerCrowd => {
      const material = new THREE.MeshLambertMaterial({
        vertexColors: true,
        emissive: 0xffffff,
        emissiveIntensity: 0.05,
      });
      const made = new WalkerCrowd({
        geometry,
        bake: this.#bake,
        capacity: MAX_UNITS,
        material,
      });
      geometry.dispose();
      // After the crowd has put its skinning into the material.
      fogged(material, fog);
      return made;
    };
    this.#civilians = crowd(person.civilian);
    this.#soldiers = crowd(person.soldier);
    this.#clips = {
      walk: this.#civilians.clip('walk'),
      haul: this.#civilians.clip('haul'),
      idle: this.#civilians.clip('idle'),
      work: this.#civilians.clip('work'),
    };
    const lambert = (): THREE.Material =>
      fogged(new THREE.MeshLambertMaterial({vertexColors: true}), fog);
    this.#frames = new Instances(frameGeometry(), lambert());
    this.#horses = new Instances(horseGeometry(), lambert());
    this.#boats = new Instances(boatGeometry(), lambert());
    this.#rings = new Instances(
      new THREE.PlaneGeometry(RING_SIZE, RING_SIZE).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: SELECTION,
        map: makeRingTexture(),
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      {shadows: false},
    );
    // A unit square from its left edge, leant back to face the camera, and
    // drawn over whatever stands in front.
    this.#bars = new Instances(
      new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0).rotateX(-PITCH),
      new THREE.MeshBasicMaterial({
        depthTest: false,
        depthWrite: false,
        // Transparent at full opacity, for the queue: three draws the whole
        // opaque list before any transparent object, and the ground decals
        // (boot prints) are transparent, so an opaque bar would be drawn
        // under the prints that cross it.
        transparent: true,
        toneMapped: false,
      }),
      {shadows: false, colours: true},
    );
    for (const mesh of this.#bars.object.children) mesh.renderOrder = 1;
    this.group.add(
      this.prints.mesh,
      this.#civilians.mesh,
      this.#soldiers.mesh,
      this.#frames.object,
      this.#horses.object,
      this.#boats.object,
      this.#rings.object,
      this.#bars.object,
    );
  }

  /** How far into its clip somebody's walk or work is, 0..1 and beyond;
   * undefined for one not drawn yet. */
  phaseOf(id: EntityId): number | undefined {
    return this.#motion.get(id)?.phase;
  }

  /** Which way somebody is drawn facing, in radians about y; undefined for
   * one not drawn yet. */
  headingOf(id: EntityId): number | undefined {
    return this.#motion.get(id)?.heading;
  }

  /** A bar over somebody wounded: what is left of its health. */
  #bar(
    x: number,
    y: number,
    z: number,
    left: number,
    matrix: THREE.Matrix4,
  ): void {
    const from = x - BAR_WIDE / 2;
    // The tilt gave the square depth, which shrinks with its height.
    matrix.makeScale(BAR_WIDE + 0.04, BAR_HIGH + 0.04, BAR_HIGH + 0.04);
    matrix.setPosition(from - 0.02, y, z);
    this.#bars.add(matrix, BAR_BACK);
    matrix.makeScale(BAR_WIDE * left, BAR_HIGH, BAR_HIGH);
    matrix.setPosition(from, y, z);
    this.#bars.add(matrix, HEALTH[left > 0.5 ? 2 : left > 0.25 ? 1 : 0]!);
  }

  /** What each loaded boat has aboard, which only the art draws. */
  /** The paddies as they stand now (fieldSpot.ts). */
  useFields(fields: readonly Field[]): void {
    this.#fields = fields;
  }

  /** Where each building's worker stands at work (postSpot.ts). */
  usePosts(posts: Posts): void {
    this.#posts = posts;
  }

  carrying(boats: readonly BoatCargo[]): void {
    this.#cargo = new Map(boats.map(b => [b.id, b.goods]));
  }

  /** Draw everybody with their art from now on. */
  useArt(art: PeopleLayer): void {
    this.#art = art;
    this.group.add(art.group);
    // The stand-ins are emptied for good.
    this.#civilians.mesh.visible = false;
    this.#soldiers.mesh.visible = false;
  }

  select(ids: readonly EntityId[]): void {
    this.#selected = new Set(ids);
  }

  /** Civilians are pale in their seat's colour, soldiers full strength. */
  #tint(owner: Owner, soldier: boolean): THREE.Color {
    const key = owner * 2 + (soldier ? 1 : 0);
    let tint = this.#tints[key];
    if (!tint) {
      tint = new THREE.Color(SEAT_COLOURS[owner] ?? WALL);
      if (!soldier) tint.lerp(new THREE.Color(0xffffff), 0.38);
      this.#tints[key] = tint;
    }
    return tint;
  }

  frame(
    units: SabReader,
    now: number,
    frustum: THREE.Frustum,
    goods: GoodsLayer,
    pace = 1,
    clock = now,
  ): void {
    units.poll(now);
    const {prev, latest} = units;
    const t = Math.min(1, (now - units.latestObservedAt) / PUBLISH_INTERVAL_MS);
    // Everything below is animated in game time: nothing moves while paused,
    // and at twice the speed everything does twice as fast. (`now` is wall
    // time and only places a unit between two snapshots.)
    const dt = Math.min(0.1, Math.max(0, (now - this.#lastNow) / 1000)) * pace;
    this.#lastNow = now;
    const inGame = pace > 0 ? 1 / pace : 0;
    this.#tick++;
    this.drawn.length = 0;

    const matrix = new THREE.Matrix4();
    const person = new THREE.Matrix4();
    const bone = new THREE.Matrix4();
    const local = new THREE.Matrix4();
    const at = new THREE.Vector3();
    const turn = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const sphere = new THREE.Sphere(new THREE.Vector3(), 1.2);
    const flat = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(1, 0, 0),
      -Math.PI / 2,
    );

    this.#civilians.begin();
    this.#soldiers.begin();
    this.#frames.begin();
    this.#horses.begin();
    this.#boats.begin();
    this.#rings.begin();
    this.#bars.begin();
    this.#art?.begin();
    this.prints.begin(clock);
    let people = 0;

    for (let i = 0; i < latest.count; i++) {
      const id = latest.ids[i]!;
      const row = i * AUX_STRIDE;
      const owner = latest.aux[row + ownerAt]!;
      const kind = latest.aux[row + kindAt]! as Kind;
      const action = latest.aux[row + actionAt]!;
      let x = latest.xs[i]!;
      let z = latest.ys[i]!;
      const before = prev.index.get(id);
      let dx = 0;
      let dz = 0;
      if (before !== undefined) {
        dx = x - prev.xs[before]!;
        dz = z - prev.ys[before]!;
        x = prev.xs[before]! + dx * t;
        z = prev.ys[before]! + dz * t;
      }
      if (owner !== this.#viewer && !this.#fog.canSee(x, z)) continue;
      // A jump is a unit that came out of a building, not a step.
      const per = PUBLISH_INTERVAL_MS / 1000;
      const raw = Math.hypot(dx, dz) / per;
      // Walking, by the sim: a soldier nudged aside by its neighbours is not.
      const walking = raw > 0.05 && raw < 20 && action === UnitAction.walk;
      // Tiles per second of game time.
      const simSpeed = walking ? raw * inGame : 0;
      let m = this.#motion.get(id);
      const dead = action === UnitAction.dead;
      const simX = x;
      const simZ = z;
      // Drawn along the sim's path with its corners rounded. The dead fall
      // where they were drawn.
      if (m && !dead) follow(m.path, x, z, dt);
      if (m) {
        x = m.path.x;
        z = m.path.z;
      }
      const profession = latest.aux[row + professionAt]! as ProfessionId;
      const look =
        latest.aux[row + targetAt]! > 0
          ? (latest.aux[row + facingAt]! / 256) * Math.PI * 2
          : null;
      // A fisher at work is walked on to the water's edge, or out along its
      // jetty, and back.
      let spot: FishingSpot | null = null;
      let boards: Deck | null = null;
      if (profession === Job.fisher && action === UnitAction.work) {
        boards = deckFor(this.#decks(), owner, {x, y: z});
        spot = boards
          ? castingSpot(boards.jetty)
          : fishingSpot(this.#map, x, z, look ?? 0);
      }
      // A boat at its berth lies beside the pier.
      if (kind === UnitTypeId.boat && !walking) {
        spot = pierAt(this.#piers(), x, z)?.moor ?? null;
      }
      // A farmer at work is walked out into the paddy, and works along it.
      let field: FieldSpot | null = null;
      if (
        profession === Job.farmer &&
        action === UnitAction.work &&
        this.#fields.length > 0
      ) {
        const paddy = fieldAt(this.#fields, x, z);
        if (paddy) field = fieldSpot(paddy, id, clock / 1000);
      }
      // Anyone else at the door of the building they work in is walked in to
      // the place its design marks: the kiln's mouth, the anvil, the steps.
      let post: PostSpot | null = null;
      if (
        !spot &&
        !field &&
        !walking &&
        this.#posts.size > 0 &&
        (action === UnitAction.work || action === UnitAction.idle)
      ) {
        const at = postAt(this.#posts, x, z, profession);
        if (at) {
          post = postSpot(at, clock / 1000, action === UnitAction.work);
        }
      }
      // The jetty it is on, or making for.
      let deck = boards ?? m?.deck ?? null;
      let goal: {x: number; y: number} = spot ?? field ?? post ?? {x, y: z};
      if (deck && m) {
        const from = {x: x + m.offX, y: z + m.offZ};
        goal = nextStep(deck.jetty, from, goal);
      }
      // One first seen at work is on its planks already.
      let offX = goal.x - x;
      let offZ = goal.y - z;
      // One first seen is where it belongs already. The dead fall where they
      // were drawn.
      let stepping = false;
      if (m && dead) {
        offX = m.offX;
        offZ = m.offZ;
      } else if (m) {
        const gapX = offX - m.offX;
        const gapZ = offZ - m.offZ;
        const gap = Math.hypot(gapX, gapZ);
        const most = (walking ? simSpeed * SHORE_CATCH_UP : SHORE_PACE) * dt;
        const share = gap > most ? most / gap : 1;
        offX = m.offX + gapX * share;
        offZ = m.offZ + gapZ * share;
        stepping = offX !== m.offX || offZ !== m.offZ;
      }
      x += offX;
      z += offZ;
      // How far it is drawn going this frame, the sim's walk and the step
      // to the water or the post as one: what its feet are to cover.
      let speed = m?.speed ?? 0;
      let moving = m?.moving ?? false;
      if (m && dt > 0) {
        let stepX = x - m.drawnX;
        let stepZ = z - m.drawnZ;
        if (Math.hypot(stepX, stepZ) > JUMP) stepX = stepZ = 0;
        speed = Math.hypot(stepX, stepZ) / dt;
        const steady = 1 - Math.exp(-dt / STEADY);
        m.goX += (stepX / dt - m.goX) * steady;
        m.goZ += (stepZ / dt - m.goZ) * steady;
        // Still catching up with where the sim has stopped it counts too.
        const arriving =
          m.moving &&
          action !== UnitAction.fight &&
          Math.hypot(simX - m.path.x, simZ - m.path.z) > 0.02;
        moving =
          !dead &&
          (walking || stepping || arriving) &&
          speed > (m.moving ? STOP_MOVING : START_MOVING);
      }
      const out = deck !== null && onDeck(deck.jetty, {x, y: z});
      // Done with a jetty once it is off it with no call to go back.
      if (!boards && !out && Math.hypot(offX, offZ) < 0.02) deck = null;
      const def = unitDef(kind);
      const good = latest.aux[row + goodAt]! as GoodId | typeof NO_GOOD;
      const working = action === UnitAction.work || action === UnitAction.fight;
      const wanted: ClipName = moving
        ? good !== NO_GOOD
          ? 'haul'
          : 'walk'
        : working
          ? 'work'
          : 'idle';

      if (!m) {
        // Out of step with the others from the start.
        m = {
          heading: ((id * 2.399) % (Math.PI * 2)) - Math.PI,
          turning: 0,
          path: {x: x - offX, z: z - offZ},
          drawnX: x,
          drawnZ: z,
          goX: 0,
          goZ: 0,
          moving: false,
          speed: 0,
          phase: (id * 0.618) % 1,
          clip: wanted,
          fadeRow: 0,
          fade: 0,
          row: 0,
          seen: 0,
          offX,
          offZ,
          deck,
        };
        m.row = frameAt(this.#clips[wanted], m.phase);
        this.#motion.set(id, m);
      }
      m.seen = this.#tick;
      m.drawnX = x;
      m.drawnZ = z;
      m.moving = moving;
      m.speed = speed;
      m.offX = offX;
      m.offZ = offZ;
      m.deck = deck;
      if (m.clip !== wanted) {
        m.fadeRow = m.row;
        m.fade = 1;
        m.clip = wanted;
      }
      m.fade = Math.max(0, m.fade - dt / FADE);
      const clip = this.#clips[wanted];
      m.phase += moving && !dead ? (speed * dt) / STRIDE : dt / clip.duration;
      m.row = frameAt(clip, dead ? 0 : m.phase);

      // The way it is going, or what it works at or fights.
      const aim = moving
        ? Math.hypot(m.goX, m.goZ) > STOP_MOVING
          ? Math.atan2(m.goX, m.goZ)
          : null
        : (spot?.heading ?? field?.heading ?? post?.heading ?? look);
      turnToward(m, dead ? null : aim, dt);

      // Boots on the ground: not boats, nor hooves, nor the fallen.
      if (
        kind !== UnitTypeId.boat &&
        kind !== UnitTypeId.packHorse &&
        !def.mounted
      ) {
        if (moving && !dead) this.prints.walk(id, x, z, owner === this.#viewer);
        else this.prints.stand(id, x, z);
      }

      // In the paddy, in the mud under its water; out on a jetty, on its
      // planks; a boat afloat, or aground where the bed stands out of the
      // water; else on the ground.
      const ground = heightAt(this.#map, x, z);
      const floor =
        kind === UnitTypeId.boat
          ? Math.max(WATER_SURFACE, ground)
          : deck && out
            ? deck.jetty.level
            : field && Math.hypot(field.x - x, field.y - z) < 0.6
              ? ground + field.rise
              : post && Math.hypot(post.x - x, post.y - z) < 0.6
                ? post.floor
                : ground;
      sphere.center.set(x, floor + 0.5, z);
      if (!frustum.intersectsSphere(sphere)) continue;
      const art = this.#art;
      const heights = art?.heights(kind);
      if (!dead) {
        const hp = latest.aux[row + healthAt]!;
        if (hp < 255) {
          // A rider sits higher than somebody on foot.
          const up =
            heights?.bar ?? (def.mounted ? BAR_UP + HORSE_BACK - 0.2 : BAR_UP);
          this.#bar(x, floor + up, z, hp / 255, matrix);
        }
        this.drawn.push({id, x, y: floor + (heights?.middle ?? 0.4), z});
        if (this.#selected.has(id)) {
          at.set(x, floor + 0.06, z);
          // True to life, the art's people are smaller than the stand-ins.
          scale.setScalar(
            (art ? (def.mounted ? 0.9 : 0.7) : 1) *
              (1 + RING_SWELL * LOOK_CLOCK.pulse.value),
          );
          // A true circle: turning it would show nothing.
          this.#rings.add(matrix.compose(at, turn.identity(), scale));
        }
      }
      if (art) {
        art.add(
          {
            id,
            kind,
            profession,
            tint: this.#tint(owner, true),
            x,
            floor,
            z,
            heading: m.heading,
            moving,
            speed,
            action,
            work: post?.work ?? 0,
            ability: (latest.aux[row + flagsAt]! & FLAG_ABILITY) !== 0,
            cooling: (latest.aux[row + flagsAt]! & FLAG_COOLING) !== 0,
            attacking: latest.aux[row + orderAt] === Order.attack,
            health: latest.aux[row + healthAt]!,
            good,
            count: latest.aux[row + countAt]!,
            cargo: this.#cargo.get(id),
          },
          dt,
          goods,
        );
        people++;
        continue;
      }

      turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, m.heading);
      const tall = def.soldier ? 1.12 : 1;
      const k = RIG_SCALE * tall;
      scale.set(k, k, k);
      at.set(x, floor, z);

      if (kind === UnitTypeId.boat) {
        scale.setScalar(0.75);
        this.#boats.add(matrix.compose(at, turn, scale));
        continue;
      }
      const horse = kind === UnitTypeId.packHorse;
      if (horse || def.mounted) {
        scale.setScalar(1);
        this.#horses.add(matrix.compose(at, turn, scale));
        if (horse) {
          if (good !== NO_GOOD) {
            const count = Math.min(MOST_ON_BACK, latest.aux[row + countAt]!);
            for (let n = 0; n < count; n++) {
              local.makeTranslation(0, HORSE_BACK, 0.14 - n * 0.22);
              local.multiply(bone.makeRotationY(Math.PI / 2));
              goods.add(good, person.multiplyMatrices(matrix, local));
            }
          }
          continue;
        }
        // The rider sits.
        scale.set(k, k, k);
        at.y += HORSE_BACK - 0.34;
      }

      if (dead) {
        turn.multiply(flat);
        at.y += 0.1;
      }
      person.compose(at, turn, scale);
      const tint = this.#tint(owner, def.soldier);
      const body = def.soldier ? this.#soldiers : this.#civilians;
      body.add(person, tint, m.row, m.fadeRow, m.fade);
      people++;
      if (dead) continue;

      if (def.soldier) {
        const arm =
          kind === UnitTypeId.musketeer
            ? Good.matchlock
            : kind === UnitTypeId.samurai
              ? Good.sword
              : Good.spear;
        // Held upright in the right hand.
        boneMatrixAt(this.#bake, this.#hand, m.row, bone);
        local.makeRotationX(-0.25);
        local.multiply(matrix.makeRotationZ(Math.PI / 2));
        local.scale(at.setScalar(1.5 / RIG_SCALE));
        local.setPosition(-0.34, 1.25, 0.1);
        goods.add(arm, matrix.multiplyMatrices(person, bone).multiply(local));
      }

      if (good !== NO_GOOD) {
        boneMatrixAt(this.#bake, this.#chest, m.row, bone);
        bone.premultiply(person);
        this.#frames.add(bone);
        const count = Math.max(
          1,
          Math.min(MOST_ON_BACK, latest.aux[row + countAt]!),
        );
        // Back at the good's own size, whatever the bearer is scaled to.
        const k2 = 1 / RIG_SCALE;
        for (let n = 0; n < count; n++) {
          local.makeScale(k2, k2, k2);
          local.setPosition(0, LOAD_Y + n * goods.heights[good]! * k2, LOAD_Z);
          goods.add(good, matrix.multiplyMatrices(bone, local));
        }
      }
    }

    this.#civilians.end();
    this.#soldiers.end();
    this.#frames.end();
    this.#horses.end();
    this.#boats.end();
    this.#rings.end();
    this.#bars.end();
    this.#art?.end(latest.count);
    this.prints.end();
    this.count = people;

    // Forget those who are gone.
    if (this.#motion.size > latest.count + 256) {
      for (const [id, m] of this.#motion) {
        if (this.#tick - m.seen > 120) this.#motion.delete(id);
      }
    }
  }

  dispose(): void {
    this.#art?.dispose();
    this.prints.dispose();
    this.#civilians.dispose();
    this.#soldiers.dispose();
    this.#bake.texture.dispose();
    for (const i of [
      this.#frames,
      this.#horses,
      this.#boats,
      this.#rings,
      this.#bars,
    ]) {
      i.dispose();
    }
  }
}
