/**
 * The people, horses and boats drawn with their art: one instanced walker
 * for each kind (walker/), refilled each frame. The view works out where each
 * unit is and which way it faces; this picks its clip, draws it, and puts
 * what it carries where it belongs.
 */
import * as THREE from 'three';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import {NO_GOOD} from '../../sim/defs/goods.ts';
import {professionDef} from '../../sim/defs/professions.ts';
import * as Good from '../../sim/ids/goodIdEnum.ts';
import * as Job from '../../sim/ids/professionIdEnum.ts';
import type {
  EntityId,
  GoodId,
  ProfessionId,
  UnitTypeId,
} from '../../sim/ids/types.ts';
import * as UnitAction from '../../sim/ids/unitActionEnum.ts';
import * as U from '../../sim/ids/unitTypeIdEnum.ts';
import {fogged, type Fog} from '../fog.ts';
import type {GoodsLayer} from '../goodsLayer.ts';
import {Instances} from '../instances.ts';
import {
  boneMatrixAt,
  frameAt,
  type BakedClip,
  type BoneBake,
} from '../walker/bakeBones.ts';
import {WalkerCrowd} from '../walker/walkerCrowd.ts';
import {artDepthMaterial, artMaterial, patchArt} from './artMaterial.ts';
import type {ArtAtlas} from './atlas.ts';
import {heldPhase, type ClipName} from './clips.ts';
import type {HorseModel, PersonModel, UnitKit} from './unitKit.ts';

/** What a carrier takes in the tubs of a pole: what is small or loose, and
 * would fill a basket. Everything else goes on the back frame. */
const POLE_GOODS: ReadonlySet<number> = new Set([
  Good.fish,
  Good.charcoal,
  Good.ash,
  Good.ironSand,
  Good.sulfur,
  Good.saltpetre,
]);

/** And what hangs from the pole's cords by itself: casks and chests, which no
 * tub would take. */
const SLUNG_GOODS: ReadonlySet<number> = new Set([Good.sake, Good.tea]);

/** Tiles walked in one cycle of a walk, on foot and on horseback. */
const STRIDE = 0.55;
const HORSE_STRIDE = 0.9;
const GALLOP_STRIDE = 1.7;
/** Tiles a second above which a horse gallops. */
const GALLOP_SPEED = 2;
/** Seconds a change of clip takes. */
const FADE = 0.2;
/** Seconds a fall takes. */
const FALL = 0.9;
/** A blow rocks whoever takes it back this far, in radians, for this many
 * seconds. */
const JOLT = 0.17;
const JOLT_SECONDS = 0.28;
/** Where a hit rocks a body about, in metres up: the feet, or the saddle. */
const SADDLE_PIVOT = 1.7;
/** A shot sets the action to fighting for a moment. Fighting that goes on
 * longer than this is blows, not the shot. */
const SHOT_SECONDS = 0.4;
/** A good is drawn this big on a back. The stand-in goods were modelled for
 * people half as large again as life. */
const GOODS_SCALE = 0.62;
/** And this much smaller again in a tub, to sit inside its rim. */
const IN_TUB = 0.6;
/** This size, a cask or chest is as wide as the cords' ends are apart. */
const IN_SLING = 0.8;
/** Every other one of a stack is turned this far, in radians, so that two
 * blocks of stone do not read as one. */
const STACK_TWIST = 0.28;
/** The most goods drawn on one person; a pack horse has three places. */
const MOST_CARRIED = 3;
const CAPACITY = 2048;

/** Where each carrier's goods go; anyone else carries on the back. */
const LOOKS: ReadonlyMap<string, keyof PersonModel['anchors']> = new Map([
  ['carrier', 'frame'],
  ['carrierPole', 'tubs'],
  ['carrierSling', 'slings'],
]);

/** What the view knows of one unit in view. */
export interface UnitSeen {
  id: EntityId;
  kind: UnitTypeId;
  profession: ProfessionId;
  /** The owner's colour. */
  tint: THREE.Color;
  x: number;
  floor: number;
  z: number;
  heading: number;
  moving: boolean;
  /** Tiles a second. */
  speed: number;
  action: number;
  /** Its ability is running: a spear wall set, a charge. */
  ability: boolean;
  /** Its ability cannot be used again yet: for a musketeer, a shot has been
   * fired and the gun is being loaded. */
  cooling: boolean;
  /** Ordered to attack, so a spearman on the move runs with his spear down. */
  attacking: boolean;
  /** Health, 0..255. A drop is a hit. */
  health: number;
  good: GoodId | typeof NO_GOOD;
  count: number;
  /** For a pose sheet (render/dev/cast.ts): show this share of the way
   * through the clip, whatever the time. */
  moment?: number;
}

/** One playing clip, with the one it is leaving. */
interface Playing {
  clip: string;
  phase: number;
  row: number;
  fadeRow: number;
  fade: number;
}

interface Motion {
  rider: Playing;
  horse: Playing;
  /** Seconds since it died; 0 while it lives. */
  dead: number;
  /** Seconds since a musketeer fired, while it loads; else -1. */
  loading: number;
  /** Health as last seen, and seconds left of a hit's jolt. */
  health: number;
  jolt: number;
  seen: number;
}

interface Heights {
  /** For the health bar, and for a click, in tiles over the ground. */
  bar: number;
  middle: number;
}

function start(phase: number): Playing {
  return {clip: '', phase, row: 0, fadeRow: 0, fade: 0};
}

/** Move a playing clip on: `cycles` is how far, and `held` stops it at that
 * share of the clip in place of looping. */
function play(
  playing: Playing,
  clip: BakedClip,
  dt: number,
  cycles: number,
  held?: number,
): void {
  if (playing.clip !== clip.name) {
    playing.fadeRow = playing.row;
    // Nothing to fade from the first time.
    playing.fade = playing.clip === '' ? 0 : 1;
    playing.clip = clip.name;
  }
  playing.fade = Math.max(0, playing.fade - dt / FADE);
  playing.phase += cycles;
  playing.row = frameAt(
    clip,
    held === undefined ? playing.phase : heldPhase(held, clip.frames),
  );
}

function clipOf(bake: BoneBake, name: string): BakedClip {
  const clip = bake.clips.find(c => c.name === name);
  if (!clip) throw new Error(`no baked clip "${name}"`);
  return clip;
}

/** Which design a unit wears: a soldier's by its kind, anyone else's by its
 * trade. A settler with none is a carrier, who takes up the pole only for
 * what goes in its tubs or hangs from it. */
export function designOf(
  kind: UnitTypeId,
  profession: ProfessionId,
  good: GoodId | typeof NO_GOOD = NO_GOOD,
): string {
  if (kind === U.ashigaru) return 'ashigaru';
  if (kind === U.musketeer) return 'musketeer';
  if (kind === U.samurai) return 'samurai';
  if (profession !== Job.none) return professionDef(profession).key;
  if (SLUNG_GOODS.has(good)) return 'carrierSling';
  return POLE_GOODS.has(good) ? 'carrierPole' : 'carrier';
}

/** Which clip a person plays. */
export function clipFor(unit: UnitSeen): ClipName {
  if (unit.action === UnitAction.dead) return 'death';
  const soldier =
    unit.kind === U.ashigaru ||
    unit.kind === U.musketeer ||
    unit.kind === U.samurai;
  if (unit.moving) {
    if (unit.kind === U.samurai && unit.ability) return 'charge';
    if (unit.kind === U.ashigaru && unit.attacking) return 'charge';
    return !soldier && unit.good !== NO_GOOD ? 'haul' : 'walk';
  }
  if (unit.action === UnitAction.fight) return soldier ? 'fight' : 'work';
  if (unit.kind === U.ashigaru && unit.ability) return 'brace';
  if (unit.action === UnitAction.work && !soldier) return 'work';
  if (unit.kind === U.musketeer && unit.cooling) return 'reload';
  return 'idle';
}

export class PeopleLayer {
  readonly group = new THREE.Group();
  readonly kit: UnitKit;
  #materials: THREE.Material[] = [];
  #people = new Map<string, WalkerCrowd>();
  #horses: {ridden: WalkerCrowd; bare: WalkerCrowd; laden: WalkerCrowd};
  #boats: Instances;
  #reins: Instances;
  #motion = new Map<EntityId, Motion>();
  #tick = 0;
  #matrix = new THREE.Matrix4();
  #body = new THREE.Matrix4();
  #bone = new THREE.Matrix4();
  #local = new THREE.Matrix4();
  #at = new THREE.Vector3();
  #end = new THREE.Vector3();
  #turn = new THREE.Quaternion();
  #scale = new THREE.Vector3();

  constructor(kit: UnitKit, atlas: ArtAtlas, fog: Fog) {
    this.kit = kit;
    const crowd = (model: PersonModel | HorseModel): WalkerCrowd => {
      const material = new THREE.MeshLambertMaterial({
        vertexColors: true,
        // The cut only where there are holes: see artMaterial.ts.
        alphaTest: atlas.needsCut(model.geometry) ? 0.4 : 0,
      });
      const made = new WalkerCrowd({
        geometry: model.geometry,
        bake: model.bake,
        capacity: CAPACITY,
        material,
      });
      // After the crowd, which sets the shader's patch rather than adding
      // to it.
      patchArt(material, atlas);
      fogged(material, fog);
      made.mesh.visible = false;
      this.group.add(made.mesh);
      return made;
    };
    for (const [key, model] of kit.people) this.#people.set(key, crowd(model));
    this.#horses = {
      ridden: crowd(kit.horses.ridden),
      bare: crowd(kit.horses.bare),
      laden: crowd(kit.horses.laden),
    };
    const solid = (geometry: THREE.BufferGeometry): Instances => {
      const cut = atlas.needsCut(geometry);
      const material = fogged(artMaterial(atlas, {}, cut), fog);
      const depth = cut ? artDepthMaterial(atlas) : undefined;
      this.#materials.push(material, ...(depth ? [depth] : []));
      const made = new Instances(geometry, material, {colours: true, depth});
      this.group.add(made.object);
      return made;
    };
    this.#boats = solid(kit.boat);
    this.#reins = solid(kit.rein);
  }

  /** Over the ground, for what the view draws over and picks by. */
  heights(kind: UnitTypeId): Heights {
    // A soldier's bar clears the top of his banner, 2.6 m up on foot and
    // 3.4 m in the saddle.
    if (kind === U.samurai) return {bar: 0.93, middle: 0.45};
    if (kind === U.ashigaru || kind === U.musketeer) {
      return {bar: 0.73, middle: 0.24};
    }
    if (kind === U.packHorse) return {bar: 0.68, middle: 0.28};
    return {bar: 0.62, middle: 0.24};
  }

  begin(): void {
    this.#tick++;
    for (const crowd of this.#crowds()) crowd.begin();
    this.#boats.begin();
    this.#reins.begin();
  }

  end(living: number): void {
    for (const crowd of this.#crowds()) {
      crowd.end();
      // One with nobody in it costs nothing at all.
      crowd.mesh.visible = crowd.mesh.count > 0;
    }
    this.#boats.end();
    this.#reins.end();
    // Forget those who are gone.
    if (this.#motion.size > living + 256) {
      for (const [id, m] of this.#motion) {
        if (this.#tick - m.seen > 120) this.#motion.delete(id);
      }
    }
  }

  add(unit: UnitSeen, dt: number, goods: GoodsLayer): void {
    const world = this.#matrix.compose(
      this.#at.set(unit.x, unit.floor, unit.z),
      this.#turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, unit.heading),
      this.#scale.setScalar(1 / METRES_PER_TILE),
    );
    if (unit.kind === U.boat) {
      this.#boats.add(world, unit.tint);
      return;
    }
    let m = this.#motion.get(unit.id);
    if (!m) {
      // Out of step with the others from the start.
      m = {
        rider: start((unit.id * 0.618) % 1),
        horse: start((unit.id * 0.382) % 1),
        dead: 0,
        loading: -1,
        health: unit.health,
        jolt: 0,
        seen: 0,
      };
      this.#motion.set(unit.id, m);
    }
    m.seen = this.#tick;
    const dead = unit.action === UnitAction.dead;
    m.dead = dead ? m.dead + dt : 0;
    m.loading =
      unit.kind === U.musketeer && unit.cooling
        ? Math.max(0, m.loading) + (m.loading < 0 ? 0 : dt)
        : -1;
    m.jolt = unit.health < m.health ? JOLT_SECONDS : Math.max(0, m.jolt - dt);
    m.health = unit.health;
    if (unit.kind === U.packHorse) {
      this.#packHorse(unit, m, world, dt, goods);
      return;
    }
    // The carriers' clips are laid out alike in their bakes, so one who
    // changes between them keeps his place.
    const key = designOf(unit.kind, unit.profession, unit.good);
    const model = this.kit.people.get(key)!;
    const crowd = this.#people.get(key)!;
    let body = world;
    let name = clipFor(unit);
    // The shot itself reads as fighting for a moment: the kick, not a blow.
    if (name === 'fight' && m.loading >= 0 && m.loading < SHOT_SECONDS) {
      name = 'reload';
    }
    if (unit.kind === U.samurai) {
      // The horse, and then the rider where its back has got to.
      const horse = this.#horse(unit, m, dt);
      this.#horses.ridden.add(
        world,
        unit.tint,
        horse.row,
        horse.fadeRow,
        horse.fade,
      );
      // A dead rider has left the saddle. Following a horse that rolls over
      // would turn its own fall upright again.
      if (!dead) body = this.#onBack(world, horse.row, this.#body);
      if (name === 'brace' || name === 'haul' || name === 'work') name = 'idle';
    }
    if (m.jolt > 0 && !dead) {
      body = this.#jolted(
        body,
        m.jolt,
        unit.kind === U.samurai ? SADDLE_PIVOT : 0,
      );
    }
    const clip = clipOf(model.bake, name);
    play(
      m.rider,
      clip,
      dt,
      unit.moving ? (unit.speed * dt) / STRIDE : dt / clip.duration,
      dead
        ? m.dead / FALL
        : name === 'reload'
          ? Math.max(0, m.loading) / clip.duration
          : undefined,
    );
    // A rider's walk is the horse's: it keeps the horse's time.
    if (unit.kind === U.samurai && unit.moving) m.rider.phase = m.horse.phase;
    if (unit.moment !== undefined) {
      // A moment of 1 is the end of what plays once, not the start again.
      m.rider.row = frameAt(clip, heldPhase(unit.moment, clip.frames));
      m.rider.fade = 0;
    }
    crowd.add(body, unit.tint, m.rider.row, m.rider.fadeRow, m.rider.fade);
    if (dead) return;
    if (unit.kind === U.samurai) {
      this.#rein(model, m, world, body, unit.tint);
    }
    if (unit.good !== NO_GOOD) {
      this.#carried(unit, model, m.rider.row, body, goods);
    }
  }

  /** A body rocked back by a blow, `left` seconds of the jolt to go. */
  #jolted(body: THREE.Matrix4, left: number, pivot: number): THREE.Matrix4 {
    const back = JOLT * Math.sin((left / JOLT_SECONDS) * Math.PI);
    this.#local.makeRotationX(-back);
    // About a point this high.
    this.#local.setPosition(
      0,
      pivot * (1 - Math.cos(back)),
      pivot * Math.sin(back),
    );
    return this.#body.multiplyMatrices(body, this.#local);
  }

  dispose(): void {
    // The bake textures and the geometry they were copied from are the
    // kit's, which every view shares.
    for (const crowd of this.#crowds()) crowd.dispose();
    this.#boats.release();
    this.#reins.release();
    for (const material of this.#materials) material.dispose();
  }

  #crowds(): WalkerCrowd[] {
    const {ridden, bare, laden} = this.#horses;
    return [...this.#people.values(), ridden, bare, laden];
  }

  #horse(unit: UnitSeen, m: Motion, dt: number): Playing {
    const {bake} = this.kit.horses.ridden;
    const dead = unit.action === UnitAction.dead;
    const gallop = unit.speed > GALLOP_SPEED || unit.ability;
    const name = dead
      ? 'Death'
      : unit.moving
        ? gallop
          ? 'Gallop'
          : 'Walk'
        : 'Idle';
    const clip = clipOf(bake, name);
    play(
      m.horse,
      clip,
      dt,
      unit.moving
        ? (unit.speed * dt) / (gallop ? GALLOP_STRIDE : HORSE_STRIDE)
        : dt / clip.duration,
      dead ? m.dead / clip.duration : undefined,
    );
    if (unit.moment !== undefined) {
      // The horse as it is when its rider is that far through a clip. A fall
      // is over sooner than the horse's own.
      const share = dead
        ? Math.min(1, (unit.moment * FALL) / clip.duration)
        : unit.moment;
      m.horse.row = frameAt(clip, heldPhase(share, clip.frames));
      m.horse.fade = 0;
    }
    return m.horse;
  }

  /** The matrix that carries what was fitted to the standing horse's back to
   * where the back is in a baked row. */
  #onBack(
    world: THREE.Matrix4,
    row: number,
    out: THREE.Matrix4,
  ): THREE.Matrix4 {
    const {horses} = this.kit;
    boneMatrixAt(horses.ridden.bake, horses.back, row, this.#bone);
    return out.multiplyMatrices(world, this.#bone).multiply(horses.standing);
  }

  #packHorse(
    unit: UnitSeen,
    m: Motion,
    world: THREE.Matrix4,
    dt: number,
    goods: GoodsLayer,
  ): void {
    const {horses} = this.kit;
    const horse = this.#horse(unit, m, dt);
    // The design's bales are straw bales: they are what rice and straw go in.
    const baled = unit.good === Good.rice || unit.good === Good.straw;
    const crowd = baled ? this.#horses.laden : this.#horses.bare;
    crowd.add(world, unit.tint, horse.row, horse.fadeRow, horse.fade);
    if (baled || unit.good === NO_GOOD) return;
    if (unit.action === UnitAction.dead) return;
    boneMatrixAt(horses.bare.bake, horses.back, horse.row, this.#bone);
    this.#bone.premultiply(world);
    for (let n = 0; n < Math.min(MOST_CARRIED, unit.count); n++) {
      this.#good(unit.good, this.#bone, horses.packs[n]!, 0, 1.25, goods);
    }
  }

  #good(
    good: GoodId,
    bone: THREE.Matrix4,
    anchor: THREE.Matrix4,
    level: number,
    size: number,
    goods: GoodsLayer,
    /** The anchor is where it hangs by its top, and a second hangs under the
     * first, not on it. */
    hung = false,
  ): void {
    // Goods are modelled in tiles; the person's matrix is in metres.
    const k = METRES_PER_TILE * GOODS_SCALE * size;
    this.#local
      .makeRotationY(level % 2 === 0 ? 0 : STACK_TWIST)
      .scale(this.#scale.setScalar(k))
      .setPosition(
        0,
        (hung ? -(level + 1) : level) * goods.heights[good]! * k,
        0,
      );
    goods.add(good, this.#local.premultiply(anchor).premultiply(bone));
  }

  /** The goods on a person, as many as are carried: one is one. */
  #carried(
    unit: UnitSeen,
    model: PersonModel,
    row: number,
    body: THREE.Matrix4,
    goods: GoodsLayer,
  ): void {
    const good = unit.good as GoodId;
    boneMatrixAt(model.bake, model.chest, row, this.#bone);
    this.#bone.premultiply(body);
    const look = LOOKS.get(model.key) ?? 'back';
    const places = model.anchors[look];
    const count = Math.max(1, Math.min(MOST_CARRIED, unit.count));
    for (let n = 0; n < count; n++) {
      // Round the places there are, then on top of what is there.
      this.#good(
        good,
        this.#bone,
        places[n % places.length]!,
        Math.floor(n / places.length),
        look === 'tubs' ? IN_TUB : look === 'slings' ? IN_SLING : 1,
        goods,
        look === 'slings',
      );
    }
  }

  /** Both reins, from the horse's bit to the rider's left hand. */
  #rein(
    model: PersonModel,
    m: Motion,
    world: THREE.Matrix4,
    body: THREE.Matrix4,
    tint: THREE.Color,
  ): void {
    const {horses} = this.kit;
    boneMatrixAt(model.bake, model.hand, m.rider.row, this.#bone);
    const hand = this.#end
      .copy(model.handAt)
      .applyMatrix4(this.#bone)
      .applyMatrix4(body);
    boneMatrixAt(horses.ridden.bake, horses.head, m.horse.row, this.#bone);
    for (const side of [1, -1]) {
      const bit = this.#at
        .copy(horses.bit)
        .setX(horses.bit.x * side)
        .applyMatrix4(this.#bone)
        .applyMatrix4(world);
      const along = this.#scale.copy(hand).sub(bit);
      const length = along.length();
      this.#turn.setFromUnitVectors(
        THREE.Object3D.DEFAULT_UP,
        along.divideScalar(length),
      );
      this.#local.compose(
        bit,
        this.#turn,
        this.#scale.set(1 / METRES_PER_TILE, length, 1 / METRES_PER_TILE),
      );
      this.#reins.add(this.#local, tint);
    }
  }
}
