/**
 * The people, horses and boats drawn with their art: one instanced walker
 * for each kind (walker/), refilled each frame. The view works out where each
 * unit is and which way it faces; this picks its clip, draws it, and puts
 * what it carries where it belongs.
 */
import * as THREE from 'three';
import {
  BACK,
  FRONT,
  LEGS,
  isFront,
  sideOf,
} from '../../../tools/art/lib/horseRig.ts';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import {hash2} from '../../shared/math.ts';
import {goodEntries, NO_GOOD, type GoodAmounts} from '../../sim/defs/goods.ts';
import {professionDef} from '../../sim/defs/professions.ts';
import {TICKS_PER_SECOND} from '../../sim/defs/time.ts';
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
import {arrowAt, type Point} from '../arrows.ts';
import {corpseSink} from '../corpseSink.ts';
import {fogged, type Fog} from '../fog.ts';
import type {Footfall, Footing} from '../footprints.ts';
import type {GoodsLayer} from '../goodsLayer.ts';
import type {Hands} from '../handover.ts';
import {Instances} from '../instances.ts';
import type {PileSlot} from '../pileSlot.ts';
import {
  boneMatrixAt,
  frameAt,
  type BakedClip,
  type BoneBake,
} from '../walker/bakeBones.ts';
import {WalkerCrowd} from '../walker/walkerCrowd.ts';
import {artDepthMaterial, artMaterial, patchArt} from './artMaterial.ts';
import type {ArtAtlas} from './atlas.ts';
import {blowsOf, passes} from './blows.ts';
import {
  heldAt,
  HOIST_SECONDS,
  lookOf,
  settled,
  STOOP_SECONDS,
  turned,
} from './carryClips.ts';
import {
  heldPhase,
  workClip,
  workStyle,
  workStyles,
  type ClipName,
} from './clips.ts';
import type {Effects} from './effects.ts';
import {
  cycleTiles,
  GAITS,
  LONG_GAITS,
  longName,
  longShare,
  RUN_FROM,
  WALK_UNDER,
  type GaitName,
} from './gait.ts';
import {HORSE_GAITS, horseStride, type HorseGaitName} from './horseGait.ts';
import {CLUB_LANDS, SLASH_LANDS, THRUST_LANDS} from './soldierClips.ts';
import {Streaks} from './streaks.ts';
import type {HorseModel, PersonModel, UnitKit} from './unitKit.ts';
import {HEARD, type LandStyle} from './workClipsLand.ts';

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

/** Tiles a second over which a horse goes up from each gait to the next
 * (walk, trot, gallop), and under which it comes back down: a walk at a
 * pack horse's pace would be a scurry, and a gallop a horse going nowhere.
 * At these a walk takes up to 1.5 strides a second. A pack horse trots; a
 * samurai's horse gallops, and trots with the foot. */
const HORSE_UP: readonly [number, number] = [0.62, 1.8];
const HORSE_DOWN: readonly [number, number] = [0.52, 1.65];
/** Seconds a change of clip takes. */
const FADE = 0.2;
/** Seconds over which a stride lengthens or shortens with the pace. */
const STRIDE_EASE = 0.3;
/** Seconds over which the pace that picks a walk or a run is evened out: the
 * drawn step jumps a little from frame to frame and round every corner, and
 * somebody near the change would else break into a run and drop back to a
 * walk again and again. From standing, a few steps are walked first. */
const GAIT_EASE = 0.4;
/** Seconds after a soldier stands to fight that its first blow lands. The
 * sim strikes as it closes, and again each time the clip comes round. */
const FIRST_BLOW = 0.15;
/** Seconds a fall takes. */
const FALL = 0.9;
/** A blow rocks whoever takes it back this far, in radians, for this many
 * seconds. */
const JOLT = 0.24;
const JOLT_SECONDS = 0.36;
/** Where a hit rocks a body about, in metres up: the feet, or the saddle. */
const SADDLE_PIVOT = 1.7;
/** A shot sets the action to fighting for a moment. Fighting that goes on
 * longer than this is blows, not the shot. */
const SHOT_SECONDS = 0.4;
/** Goods are their true size on a back, and this much smaller in a tub, to
 * sit inside its rim. */
const IN_TUB = 0.85;
/** A tub's floor is this far under where its load is drawn, in tiles: the
 * tubs stand 0.865 m under the chest's joint (designs/units/carrier.ts),
 * less their floor's thickness, and the load 0.56 (unitKit.ts). */
const TUB_DEEP = 0.26 / METRES_PER_TILE;
/** What goes into a tub as it lay in the pile is drawn in to this share of
 * its girth as it comes over the rim, to go in between the staves: a sack
 * gives. */
const TUB_FIT = 0.72;
/** This size, a cask or chest is as wide as the cords' ends are apart. */
const IN_SLING = 0.85;
/** A horse walks beside whoever leads it, this far to his left, in metres;
 * and one that is a good this far behind (a pack horse as the sim has it,
 * LEAD_ROPE). */
const LED_ASIDE = 1.1;
const LED_BEHIND = 0.5;
/** The coat of a horse that is a good, among the kit's: the one it stands
 * in a stack in (goodsKit.ts bakes the bay), so that it is the same horse
 * led away. */
const GOOD_COAT = 0;
/** The rope from a pack horse's head to its leader's hand hangs this far
 * at its middle, in metres. */
const ROPE_SAG = 0.14;
const HEMP = new THREE.Color(0x8a6c40);
/** Where goods stand on the boat's deck, in metres, bow to +z: two stations
 * clear of the mast, one forward and one aft, and two sides. */
const DECK_HEIGHT = 0.43;
const DECK_PLACES: readonly (readonly [number, number])[] = [
  [0.22, 0.58],
  [-0.22, 0.58],
  [0.22, -0.55],
  [-0.22, -0.55],
];
/** Every other one of a stack is turned this far, in radians, so that two
 * blocks of stone do not read as one. */
const STACK_TWIST = 0.28;
/** A shot: seconds after the sim fires that the gun kicks (the reload
 * clip's kick, soldierClips.ts), how long its smoke hangs, how many puffs
 * make it, and how far past the left hand on the fore-end the muzzle is,
 * in metres along the aim. */
const SHOT_KICK = 0.12;
const SMOKE_LIFE = 1.8;
const SMOKE_PUFFS = 5;
const MUZZLE_AHEAD = 0.95;
/** The most puffs drawn at once: 50 shots in the air. */
const MOST_PUFFS = 250;
const SMOKE_GREY = new THREE.Color(0xd9d4c8);
const FLASH = new THREE.Color(0xffd27a);
/** Seconds a blow takes to land after the sim strikes: the hit is felt
 * then. Whoever is struck flinches for `FLINCH` seconds, as much as
 * `FLINCH_MOST` of the way to the flinch pose. */
const HIT_DELAY = 0.15;
const FLINCH = 0.5;
const FLINCH_MOST = 0.9;
/** How far before its middle a body is struck, in metres; and where a
 * soldier's blow meets a wall, to the left, up and ahead. */
const STRUCK_AHEAD = 0.25;
const WALL_BLOW = [0, 1.1, 2] as const;
/** Degrees each way a fall may be turned from straight back, so that the
 * dead do not all lie alike. */
const FALL_TURN = 50;
/** The most goods drawn on one person. A pack horse shows every one it
 * has: round its three places, then on top of what is there. */
const MOST_CARRIED = 3;
const CAPACITY = 2048;

/** Metres from which a load is long: brought round to its place on the back
 * it points ahead as it passes the head. */
const LONG = 0.6;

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
  /** Which of its trade's work motions it makes, from 0 (the first if left
   * out, or if it has not that many). */
  work?: number;
  /** Its ability is running: a spear wall set, a charge. */
  ability: boolean;
  /** Its ability cannot be used again yet: for a musketeer, a shot has been
   * fired and the gun is being loaded. */
  cooling: boolean;
  /** Ordered to attack, so a spearman on the move runs with his spear down. */
  attacking: boolean;
  /** Health, 0..255. A drop is a hit. */
  health: number;
  /** What it carries or is sent for, which says how it is drawn carrying;
   * and how many of it are drawn with it. */
  good: GoodId | typeof NO_GOOD;
  count: number;
  /** A second good it has with it, of another errand, and how many; none
   * if left out. */
  second?: GoodId | typeof NO_GOOD;
  secondCount?: number;
  /** Taking a load up or setting one down, or about to (handover.ts). */
  hands?: Hands | null;
  /** For a pose sheet (render/dev/cast.ts): show this share of the way
   * through the clip, whatever the time. */
  moment?: number;
  /** For a pose sheet: show this clip, which the unit's state would not
   * pick by itself (a second blow, a flinch). */
  clip?: ClipName;
  /** What a boat has aboard or a pack horse on its back, which no unit row
   * says. */
  cargo?: GoodAmounts | undefined;
  /** The pack horse this carrier has on the rope. */
  leads?: number | undefined;
  /** A pack horse with someone at its head. */
  led?: boolean;
  /** Up on a watchtower's deck, at its bows: drawn with one, but for a
   * musketeer, who keeps his gun. */
  aloft?: boolean;
  /** On a watchtower's ladder, `moment` of the way through a cycle of the
   * climb (climbs.ts). */
  climbing?: boolean;
  /** What a soldier strikes at is a building. */
  atWall?: boolean;
  /** Sim ticks since it was seen to die, which sinks the body into the
   * ground (corpseSink.ts); none if left out. */
  deadTicks?: number;
}

/** One playing clip, with the one it is leaving. */
interface Playing {
  clip: string;
  phase: number;
  /** The rows drawn, and how much of the second. */
  row: number;
  fadeRow: number;
  fade: number;
  /** The baked clip in the first row, and its phase there. */
  shown: BakedClip | null;
  shownPhase: number;
  /** The clip being left, which goes on playing under the new one while it
   * fades out: in step with it if both are gaits, else at its own time, or
   * held where it was if it does not loop. */
  leaving: BakedClip | null;
  leavingPhase: number;
  leavingFade: number;
  leavingRate: number;
  leavingInStep: boolean;
  /** Whether the clip in the first row plays once and stays. */
  held: boolean;
  /** Of the way from a gait's short stride to its long one, eased; -1 until
   * first moving. */
  long: number;
}

/** A crowd for each way a horse is drawn. */
interface HorseCrowds {
  ridden: WalkerCrowd;
  bare: WalkerCrowd;
  loose: WalkerCrowd;
}

/** Which of `coats` the horse with this number wears. */
export function coatOf(id: number, coats: number): number {
  return Math.floor(hash2(id, 91) * coats);
}

/** Which of `sets` of clothes the person with this number wears, for good. */
export function clothesOf(id: number, sets: number): number {
  return Math.floor(hash2(id, 47) * sets);
}

interface Motion {
  rider: Playing;
  horse: Playing;
  /** Cycles of its work done, a whole number as each is heard (`HEARD` in
   * workClipsLand.ts); undefined while it is not at work that is. */
  beat?: number;
  /** Going at a run, and the pace, evened out, that says so. */
  running: boolean;
  steady: number;
  /** The horse's gait: walk, trot or gallop. */
  pace: number;
  /** Seconds since it died; 0 while it lives. */
  dead: number;
  /** Seconds since a musketeer fired, while it loads; else -1. */
  loading: number;
  /** Health as last seen, and seconds since it last dropped. */
  health: number;
  hurt: number;
  /** Where the last shot's smoke was made, in the world: it stays there as
   * the shooter goes on, along `aim`. */
  smoke: THREE.Vector3 | null;
  aim: THREE.Vector3;
  seen: number;
  /** Who it was last drawn as, for where its feet come down. */
  model: PersonModel | null;
  /** The goods on it by place, as last drawn (placeCarried). */
  carried: (GoodId | typeof NO_GOOD)[];
}

interface Heights {
  /** For the health bar, and for a click, in tiles over the ground. */
  bar: number;
  middle: number;
}

function start(phase: number): Playing {
  return {
    clip: '',
    phase,
    row: 0,
    fadeRow: 0,
    fade: 0,
    shown: null,
    shownPhase: 0,
    leaving: null,
    leavingPhase: 0,
    leavingFade: 0,
    leavingRate: 0,
    leavingInStep: false,
    held: false,
    long: -1,
  };
}

/** How far back a blow has knocked somebody, `u` of the way through: at once,
 * and slowly up again. */
const knocked = (u: number): number => Math.sin(Math.PI * Math.sqrt(u));

/** A clip of walking or running, whose phase is the feet's. */
/** The clips of taking a load up and setting it down. */
const HELD: ReadonlySet<string> = new Set(['stoop', 'hoist', 'cradleHoist']);

const isGait = (name: string): boolean =>
  cycleTiles(name.replace(/\+$/, '')) !== undefined;

/**
 * Move a playing clip on: `cycles` is how far, and `held` stops it at that
 * share of the clip in place of looping. A gait with a long stride baked
 * (`long`) is drawn `share` of the way to it, the two in step; that takes
 * the second row, which a change of clip has first call on. A change to a
 * clip that is in the same pose as the one left is a `cut`, with no fade.
 */
function play(
  playing: Playing,
  clip: BakedClip,
  dt: number,
  cycles: number,
  held?: number,
  long?: BakedClip,
  share = 0,
  cut = false,
): void {
  if (playing.clip !== clip.name && cut) {
    // The same pose in both: nothing to fade from.
    playing.leaving = null;
    playing.leavingFade = 0;
    playing.clip = clip.name;
  } else if (playing.clip !== clip.name) {
    const left = playing.shown;
    // Nothing to fade from the first time.
    playing.leaving = left;
    playing.leavingFade = left ? 1 : 0;
    playing.leavingPhase = playing.shownPhase;
    playing.leavingInStep = !!left && isGait(left.name) && isGait(clip.name);
    // A gait left for standing has stopped; one that plays once stays.
    playing.leavingRate =
      left && !isGait(left.name) && playing.held === false
        ? 1 / left.duration
        : 0;
    playing.clip = clip.name;
  }
  playing.phase += cycles;
  playing.held = held !== undefined;
  const phase =
    held === undefined ? playing.phase : heldPhase(held, clip.frames);
  const far = long && share > 0.5;
  const first = far ? long : clip;
  playing.row = frameAt(first, phase);
  playing.shown = first;
  playing.shownPhase = phase;
  playing.leavingFade = Math.max(0, playing.leavingFade - dt / FADE);
  if (playing.leavingFade > 0 && playing.leaving) {
    playing.leavingPhase = playing.leavingInStep
      ? phase
      : playing.leavingPhase + playing.leavingRate * dt;
    playing.fadeRow = frameAt(playing.leaving, playing.leavingPhase);
    playing.fade = playing.leavingFade;
  } else if (long && share > 0 && share < 1) {
    playing.fadeRow = frameAt(far ? clip : long, phase);
    playing.fade = far ? 1 - share : share;
  } else {
    playing.fade = 0;
  }
}

/** The puffs of gun smoke, one instanced ball each, drawn only while a shot
 * hangs in the air. */
function gunSmoke(fog: Fog): {
  mesh: THREE.InstancedMesh;
  fade: THREE.InstancedBufferAttribute;
} {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const fade = new THREE.InstancedBufferAttribute(
    new Float32Array(MOST_PUFFS),
    1,
  );
  fade.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aFade', fade);
  const material = new THREE.MeshLambertMaterial({
    transparent: true,
    depthWrite: false,
  });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aFade;\nvarying float vFade;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvFade = aFade;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFade;')
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.a *= vFade;',
      );
  };
  material.customProgramCacheKey = () => 'gun-smoke';
  const mesh = new THREE.InstancedMesh(
    geometry,
    fogged(material, fog),
    MOST_PUFFS,
  );
  mesh.setColorAt(0, SMOKE_GREY);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.count = 0;
  mesh.visible = false;
  return {mesh, fade};
}

/** A share of the time a foot is down by which it is flat on the ground:
 * past coming down on its heel, not yet up on its toes (`footAt`). */
const FOOT_FLAT = 0.4;

const footFallsOf = new WeakMap<BoneBake, Map<string, readonly Footfall[]>>();
const soleAt = new THREE.Vector3();
const soleBone = new THREE.Matrix4();
const soleNext = new THREE.Matrix4();

/**
 * Where the middle of each sole is on the ground as its foot comes down in
 * a gait's baked clip (its short stride, or its long by `longName`), from
 * where the body is then, in tiles. Read from the bake, as the foot is drawn: where it lies flat a
 * moment after its heel comes down, and the ground that has gone by under
 * the body since, for a foot that is down stays where it was put.
 */
function footFalls(model: PersonModel, key: string): readonly Footfall[] {
  let falls = footFallsOf.get(model.bake);
  if (!falls) footFallsOf.set(model.bake, (falls = new Map()));
  let found = falls.get(key);
  if (!found) {
    const long = key.endsWith('+');
    const name = (long ? key.slice(0, -1) : key) as GaitName;
    const gait = (long ? LONG_GAITS : GAITS)[name];
    const clip = clipOf(model.bake, key);
    const since = gait.duty * FOOT_FLAT;
    found = model.feet.map((sole, i) => {
      // The left heel comes down as the cycle starts, the right half on.
      const lands = i * 0.5;
      const frame = frameAt(clip, lands + since);
      boneMatrixAt(model.bake, sole.bone, frame, soleBone);
      boneMatrixAt(model.bake, sole.bone, frame + 1, soleNext);
      const t = frame - Math.floor(frame);
      for (let e = 0; e < 16; e++) {
        soleBone.elements[e] =
          soleBone.elements[e]! * (1 - t) + soleNext.elements[e]! * t;
      }
      soleAt.copy(sole.at).applyMatrix4(soleBone);
      return {
        lands,
        ahead: (soleAt.z + gait.cycle * since) / METRES_PER_TILE,
        left: soleAt.x / METRES_PER_TILE,
      };
    });
    falls.set(key, found);
  }
  return found;
}

const hoofFallsOf = new Map<HorseGaitName, readonly Footfall[]>();

/** When each hoof comes down in a gait and where, from the horse's middle,
 * in tiles. */
function hoofFalls(name: HorseGaitName): readonly Footfall[] {
  let found = hoofFallsOf.get(name);
  if (!found) {
    const gait = HORSE_GAITS[name];
    found = LEGS.map(leg => {
      const front = isFront(leg);
      const joints = front ? FRONT : BACK;
      const duty = front ? gait.duty.front : gait.duty.back;
      return {
        lands: gait.lands[leg],
        // A hoof comes down half its time on the ground ahead of where it
        // stands under the horse.
        ahead: joints.coronet[2] / METRES_PER_TILE + (duty * gait.stride) / 2,
        left: (sideOf(leg) * joints.coronet[0]) / METRES_PER_TILE,
      };
    });
    hoofFallsOf.set(name, found);
  }
  return found;
}

/** The moment of a soldier's fighting clip that its blow lands. */
const fightLands = (kind: UnitTypeId): number =>
  kind === U.samurai
    ? SLASH_LANDS
    : kind === U.musketeer
      ? CLUB_LANDS
      : THRUST_LANDS;

const isSoldier = (kind: UnitTypeId): boolean =>
  kind === U.ashigaru || kind === U.musketeer || kind === U.samurai;

/** Each bake's clips by name, and each gait's long stride by the short
 * one's name: looked up for everyone drawn, every frame. */
const named = new WeakMap<
  BoneBake,
  {clips: Map<string, BakedClip>; long: Map<string, BakedClip>}
>();

function clipsOf(bake: BoneBake): {
  clips: Map<string, BakedClip>;
  long: Map<string, BakedClip>;
} {
  let found = named.get(bake);
  if (!found) {
    const clips = new Map(bake.clips.map(c => [c.name, c]));
    const long = new Map<string, BakedClip>();
    for (const [name] of clips) {
      const far = clips.get(longName(name));
      if (far) long.set(name, far);
    }
    found = {clips, long};
    named.set(bake, found);
  }
  return found;
}

/** A baked clip, if the bake has it. */
const maybeClip = (bake: BoneBake, name: string): BakedClip | undefined =>
  clipsOf(bake).clips.get(name);

/** What is playing, carried into another design's bake when one changes
 * design (a settler armed, a carrier given a trade): each clip as that bake
 * has it, and no fade from one it has not. */
function rehome(playing: Playing, bake: BoneBake): void {
  const own = (clip: BakedClip | null): BakedClip | null =>
    clip && (maybeClip(bake, clip.name) ?? null);
  playing.shown = own(playing.shown);
  playing.leaving = own(playing.leaving);
  // One that plays at its own time plays at this bake's.
  if (playing.leaving && playing.leavingRate > 0) {
    playing.leavingRate = 1 / playing.leaving.duration;
  }
  if (!playing.leaving) {
    playing.leavingFade = 0;
    playing.fade = 0;
  }
}

function clipOf(bake: BoneBake, name: string): BakedClip {
  const clip = maybeClip(bake, name);
  if (!clip) throw new Error(`no baked clip "${name}"`);
  return clip;
}

/** How a carrier carries one good: in the pole's tubs, from its cords, or
 * on the frame. */
function carrierFor(good: GoodId | typeof NO_GOOD): string {
  if (SLUNG_GOODS.has(good)) return 'carrierSling';
  return POLE_GOODS.has(good) ? 'carrierPole' : 'carrier';
}

/** Whether one up at a watchtower's bows draws one: all but a musketeer, who
 * keeps his gun, as the sim has them shoot (sim/systems/watchtower.ts). */
function drawsBow(kind: UnitTypeId, aloft = false): boolean {
  return aloft && kind !== U.musketeer;
}

/** What one is drawn as: a samurai up at the bows has left his horse below
 * and is drawn on foot, as any bowman is. */
export function bowmanKind(kind: UnitTypeId, aloft: boolean): UnitTypeId {
  return aloft && kind === U.samurai ? U.worker : kind;
}

/** Which design a unit wears: a soldier's by its kind, anyone else's by its
 * trade. A settler with none is a carrier, who takes up the pole only for
 * what goes in its tubs or hangs from it: with a second good, only if that
 * goes there too, else the frame takes both. */
export function designOf(
  kind: UnitTypeId,
  profession: ProfessionId,
  good: GoodId | typeof NO_GOOD = NO_GOOD,
  second: GoodId | typeof NO_GOOD = NO_GOOD,
  aloft = false,
): string {
  if (drawsBow(kind, aloft)) return 'archer';
  if (kind === U.ashigaru) return 'ashigaru';
  if (kind === U.musketeer) return 'musketeer';
  if (kind === U.samurai) return 'samurai';
  if (profession !== Job.none) return professionDef(profession).key;
  if (second === NO_GOOD) return carrierFor(good);
  if (good === NO_GOOD) return carrierFor(second);
  const look = carrierFor(good);
  return carrierFor(second) === look ? look : 'carrier';
}

/** One good on a person: which of its load it is (for the hands' slots),
 * and whether the hands are about that load. */
export interface Carried {
  good: GoodId;
  handled: boolean;
  k: number;
}

/**
 * What a person has on it, one good to a place, by place: round the places
 * there are, then on top. Each keeps the place it had (`before`, the goods
 * by place as last drawn, made the goods by place now), so the good of one
 * errand stays on its side as the other is taken up or set down; a new one
 * goes to the first place free. What is aboard already is placed before
 * what the hands are about, so of two of a good, the one in hand moves.
 */
export function placeCarried(
  unit: Pick<UnitSeen, 'good' | 'count' | 'second' | 'secondCount'>,
  before: (GoodId | typeof NO_GOOD)[],
  places: number,
): (Carried | undefined)[] {
  const rest: Carried[] = [];
  const second = unit.second ?? NO_GOOD;
  for (let k = 0; second !== NO_GOOD && k < (unit.secondCount ?? 0); k++) {
    rest.push({good: second, handled: false, k});
  }
  if (unit.good !== NO_GOOD && unit.good !== Good.horse) {
    for (let k = 0; k < unit.count; k++) {
      rest.push({good: unit.good, handled: true, k});
    }
  }
  let at: (Carried | undefined)[] = [];
  before.forEach((good, i) => {
    const j = rest.findIndex(c => c.good === good);
    if (j >= 0) at[i] = rest.splice(j, 1)[0];
  });
  for (const c of rest) {
    let i = 0;
    while (at[i]) i++;
    at[i] = c;
  }
  // One place: what is left settles down onto what is under it.
  if (places === 1) at = at.filter(c => c);
  before.length = 0;
  for (let i = 0; i < at.length; i++) before.push(at[i]?.good ?? NO_GOOD);
  return at;
}

/** The clip of the same for a load brought a few steps in the arm, if it
 * has one: walking, taking it up or setting it down, and standing with it. */
export function cradleClip(name: ClipName, count: number): ClipName | null {
  if (name === 'hoist') return 'cradleHoist';
  if (count === 0) return null;
  if (name === 'haul' || name === 'haulRun') return 'cradle';
  return name === 'idle' ? 'cradleIdle' : null;
}

/** An arrow's length in metres (tools/art/blender/bowAndArrow.py), and how
 * much bigger it is drawn each way, thick and long: true to size it is a
 * hair from the game's camera. */
const ARROW_LENGTH = 0.95;
const ARROW_SEEN = [4, 4, 1.4] as const;
const FORWARD = new THREE.Vector3(0, 0, 1);
const WHITE = new THREE.Color(0xffffff);

/** Which clip a person plays. */
export function clipFor(unit: UnitSeen): ClipName {
  if (unit.action === UnitAction.dead) return 'death';
  if (unit.climbing) return 'climb';
  if (drawsBow(unit.kind, unit.aloft)) {
    return unit.action === UnitAction.fight ? 'fight' : 'idle';
  }
  const soldier =
    unit.kind === U.ashigaru ||
    unit.kind === U.musketeer ||
    unit.kind === U.samurai;
  if (unit.moving) {
    if (unit.kind === U.samurai && unit.ability) return 'charge';
    if (unit.kind === U.ashigaru && unit.attacking) return 'charge';
    const laden = unit.count > 0 || (unit.secondCount ?? 0) > 0;
    return !soldier && laden ? 'haul' : 'walk';
  }
  if (!soldier && unit.hands && unit.hands.hoist > 0) return 'hoist';
  if (!soldier && unit.hands && unit.hands.stoop > 0) return 'stoop';
  if (unit.action === UnitAction.fight) return soldier ? 'fight' : 'work';
  if (unit.kind === U.ashigaru && unit.ability) return 'brace';
  if (unit.action === UnitAction.work && !soldier) return 'work';
  if (unit.kind === U.musketeer && unit.cooling) return 'reload';
  return 'idle';
}

export class PeopleLayer {
  readonly group = new THREE.Group();
  readonly kit: UnitKit;
  /** Where what their blows throw off is drawn, if anywhere. */
  effects: Effects | null = null;
  #materials: THREE.Material[] = [];
  /** Each design's crowds, one for each set of clothes. */
  #people = new Map<string, WalkerCrowd[]>();
  /** The horses' crowds, for each coat. */
  #horses: HorseCrowds[];
  #boats: Instances;
  #reins: Instances;
  #arrows: Instances;
  #streaks: Streaks;
  /** This frame's led horses' heads and their leaders' hands, by horse. */
  #bits = new Map<number, THREE.Vector3>();
  #hands = new Map<number, THREE.Vector3>();
  #smoke: THREE.InstancedMesh;
  #smokeFade: THREE.InstancedBufferAttribute;
  #puffs = 0;
  #motion = new Map<EntityId, Motion>();
  #tick = 0;
  #matrix = new THREE.Matrix4();
  #body = new THREE.Matrix4();
  #bone = new THREE.Matrix4();
  /** The answer `footing` gives, and its two feet: made once. */
  #feet: Footfall[] = [
    {lands: 0, ahead: 0, left: 0},
    {lands: 0.5, ahead: 0, left: 0},
  ];
  #footing: Footing = {phase: 0, cycle: 1, heading: 0, feet: [], hoof: false};
  #local = new THREE.Matrix4();
  #tilt = new THREE.Matrix4();
  #at = new THREE.Vector3();
  #end = new THREE.Vector3();
  #turn = new THREE.Quaternion();
  #scale = new THREE.Vector3();
  #from = new THREE.Vector3();
  #grip = new THREE.Matrix4();
  #lying = new THREE.Quaternion();

  constructor(kit: UnitKit, atlas: ArtAtlas, fog: Fog) {
    this.kit = kit;
    const crowd = (
      model: Pick<PersonModel | HorseModel, 'geometry' | 'bake'>,
    ): WalkerCrowd => {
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
    for (const [key, {geometry, others, bake}] of kit.people) {
      const sets = [geometry, ...others];
      this.#people.set(
        key,
        sets.map(clothes => crowd({geometry: clothes, bake})),
      );
    }
    this.#horses = kit.horses.coats.map(coat => ({
      ridden: crowd(coat.ridden),
      bare: crowd(coat.bare),
      loose: crowd(coat.loose),
    }));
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
    this.#arrows = solid(kit.arrow);
    ({mesh: this.#smoke, fade: this.#smokeFade} = gunSmoke(fog));
    this.group.add(this.#smoke);
    this.#streaks = new Streaks(fog);
    this.group.add(this.#streaks.mesh);
  }

  /** Over the ground, for what the view draws over and picks by. */
  heights(kind: UnitTypeId): Heights {
    // A samurai's bar clears the top of the flag, 3.7 m up.
    if (kind === U.samurai) return {bar: 1, middle: 0.45};
    if (kind === U.packHorse) return {bar: 0.68, middle: 0.28};
    return {bar: 0.62, middle: 0.24};
  }

  /**
   * How the feet of the one with this number were drawn going this frame,
   * for its prints (footprints.ts): its gait's clock and stride and where
   * each foot comes down, or its horse's and each hoof. `heading` is the way
   * it was drawn facing. Null if it was not drawn on the move this frame.
   * The answer is good until the next is asked for.
   */
  footing(id: number, horse: boolean, heading: number): Footing | null {
    const m = this.#motion.get(id);
    if (!m || m.seen !== this.#tick) return null;
    const out = this.#footing;
    out.heading = heading;
    out.hoof = horse;
    if (horse) {
      const name = m.horse.clip as HorseGaitName;
      const gait = HORSE_GAITS[name];
      if (!gait) return null;
      out.phase = m.horse.phase;
      out.cycle = gait.stride;
      out.feet = hoofFalls(name);
      return out;
    }
    const name = m.rider.clip as GaitName;
    const model = m.model;
    if (!GAITS[name] || !model) return null;
    // As the draw has it: no share of a long stride this bake has not got.
    const share = clipsOf(model.bake).long.has(name)
      ? Math.max(0, m.rider.long)
      : 0;
    out.phase = m.rider.phase;
    out.cycle = cycleTiles(name, share)!;
    const {shown, leaving, leavingFade, leavingInStep, fadeRow} = m.rider;
    const fading = leavingFade > 0 && leaving && shown;
    // As the feet are drawn: between the two strides baked; or, coming out
    // of another clip, between this gait's one stride then drawn and what
    // is left of that clip: another gait's stride in step with it, or where
    // the feet stood.
    const from = fading ? footFalls(model, shown.name) : footFalls(model, name);
    const to = fading
      ? leavingInStep
        ? footFalls(model, leaving.name)
        : null
      : share > 0
        ? footFalls(model, longName(name))
        : from;
    const much = fading ? leavingFade : share;
    for (const [i, foot] of this.#feet.entries()) {
      const a = from[i]!;
      let ahead = a.ahead;
      let left = a.left;
      if (to) {
        ahead = to[i]!.ahead;
        left = to[i]!.left;
      } else {
        const sole = model.feet[i]!;
        boneMatrixAt(model.bake, sole.bone, fadeRow, soleBone);
        soleAt.copy(sole.at).applyMatrix4(soleBone);
        ahead = soleAt.z / METRES_PER_TILE;
        left = soleAt.x / METRES_PER_TILE;
      }
      foot.lands = a.lands;
      foot.ahead = a.ahead + (ahead - a.ahead) * much;
      foot.left = a.left + (left - a.left) * much;
    }
    out.feet = this.#feet;
    return out;
  }

  begin(): void {
    this.#tick++;
    for (const crowd of this.#crowds()) crowd.begin();
    this.#boats.begin();
    this.#reins.begin();
    this.#arrows.begin();
    this.#streaks.begin();
    this.#bits.clear();
    this.#hands.clear();
    this.#puffs = 0;
  }

  /**
   * How many cycles of its work somebody drawn this frame has done, counted
   * so that it passes a whole number as the work is heard: the axe biting,
   * the pick landing. Undefined for one not at such work, or not drawn.
   */
  workBeat(id: EntityId): number | undefined {
    const m = this.#motion.get(id);
    return m && m.seen === this.#tick ? m.beat : undefined;
  }

  end(living: number): void {
    for (const crowd of this.#crowds()) {
      crowd.end();
      // One with nobody in it costs nothing at all.
      crowd.mesh.visible = crowd.mesh.count > 0;
    }
    this.#boats.end();
    // The lead ropes, where both ends were drawn: two lengths, hanging.
    for (const [horse, bit] of this.#bits) {
      const hand = this.#hands.get(horse);
      if (!hand) continue;
      const middle = this.#at.copy(bit).add(hand).multiplyScalar(0.5);
      middle.y -= ROPE_SAG / METRES_PER_TILE;
      this.#strap(bit, middle, HEMP);
      this.#strap(middle, hand, HEMP);
    }
    this.#reins.end();
    this.#arrows.end();
    this.#streaks.end();
    const n = this.#puffs;
    this.#smoke.count = n;
    this.#smoke.visible = n > 0;
    if (n > 0) {
      for (const a of [
        this.#smoke.instanceMatrix,
        this.#smoke.instanceColor!,
        this.#smokeFade,
      ]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, n * a.itemSize);
        a.needsUpdate = true;
      }
    }
    // Forget those who are gone.
    if (this.#motion.size > living + 256) {
      for (const [id, m] of this.#motion) {
        if (this.#tick - m.seen > 120) this.#motion.delete(id);
      }
    }
  }

  /** An arrow loosed from a watchtower's deck at `from` at whoever is at
   * `to`, in tiles, `moment` of the way through its shot (arrows.ts). */
  arrow(from: Point, to: Point, moment: number): void {
    const flight = arrowAt(from, to, moment);
    if (!flight) return;
    const {at, way} = flight;
    const ahead = this.#end.set(way.x, way.y, way.z).normalize();
    this.#turn.setFromUnitVectors(FORWARD, ahead);
    const length = (ARROW_LENGTH * ARROW_SEEN[2]) / METRES_PER_TILE;
    this.#streaks.arrow(from, to, moment, length);
    // Its middle where the flight has got to.
    this.#at
      .set(at.x, at.y, at.z)
      .addScaledVector(ahead, -(ARROW_LENGTH * ARROW_SEEN[2]) / 2);
    this.#scale.set(...ARROW_SEEN).multiplyScalar(1 / METRES_PER_TILE);
    this.#arrows.add(
      this.#matrix.compose(this.#at, this.#turn, this.#scale),
      WHITE,
    );
  }

  add(unit: UnitSeen, dt: number, goods: GoodsLayer): void {
    const world = this.#matrix.compose(
      this.#at.set(unit.x, unit.floor, unit.z),
      this.#turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, unit.heading),
      this.#scale.setScalar(1 / METRES_PER_TILE),
    );
    if (unit.kind === U.boat) {
      this.#boats.add(world, unit.tint);
      if (unit.cargo) this.#aboard(unit.cargo, world, goods);
      return;
    }
    let m = this.#motion.get(unit.id);
    if (!m) {
      // Out of step with the others from the start.
      m = {
        rider: start((unit.id * 0.618) % 1),
        horse: start((unit.id * 0.382) % 1),
        running: false,
        steady: 0,
        pace: 0,
        dead: 0,
        loading: -1,
        health: unit.health,
        hurt: Infinity,
        smoke: null,
        aim: new THREE.Vector3(),
        seen: 0,
        model: null,
        carried: [],
      };
      this.#motion.set(unit.id, m);
    }
    const watched = m.seen === this.#tick - 1;
    m.seen = this.#tick;
    const dead = unit.action === UnitAction.dead;
    // On the sim's clock when the view says when it died, so that one seen
    // again lies where it fell rather than falling again.
    m.dead = !dead
      ? 0
      : unit.deadTicks === undefined
        ? m.dead + dt
        : unit.deadTicks / TICKS_PER_SECOND;
    // The body goes into the ground before the sim lets it go, rider and
    // horse alike (corpseSink.ts). What it carried is not drawn: the sim
    // writes off the goods of the dead the tick after (staffing.ts).
    if (dead) world.elements[13]! -= corpseSink(unit.deadTicks ?? 0);
    m.loading =
      unit.kind === U.musketeer && unit.cooling
        ? Math.max(0, m.loading) + (m.loading < 0 ? 0 : dt)
        : -1;
    // A hit nobody saw is not felt when its man comes back into view, and
    // one close behind another is felt with it, rather than putting it off.
    const struckNow = watched && unit.health < m.health && m.hurt >= HIT_DELAY;
    const hurt = struckNow ? 0 : m.hurt + dt;
    if (watched && m.hurt < HIT_DELAY && hurt >= HIT_DELAY) this.#struck(unit);
    m.hurt = hurt;
    // Felt as the blow lands, not as the sim strikes.
    const struck = m.hurt - HIT_DELAY;
    m.health = unit.health;
    if (unit.kind === U.packHorse) {
      this.#packHorse(unit, m, world, dt, goods);
      return;
    }
    // The carriers' clips are laid out alike in their bakes, so one who
    // changes between them keeps his place.
    // The archer is in the art that comes after the first part: until it
    // has come, one at the bows is drawn as itself.
    if (unit.aloft && !this.#people.has('archer')) {
      unit = {...unit, aloft: false};
    }
    const key = designOf(
      unit.kind,
      unit.profession,
      unit.good,
      unit.second,
      unit.aloft,
    );
    const model = this.kit.people.get(key)!;
    if (m.model && m.model.bake !== model.bake) rehome(m.rider, model.bake);
    m.model = model;
    const sets = this.#people.get(key)!;
    const crowd = sets[clothesOf(unit.id, sets.length)]!;
    let body = world;
    let name =
      unit.clip && maybeClip(model.bake, unit.clip) ? unit.clip : clipFor(unit);
    if (name === 'work' && unit.work) {
      const other = workClip(unit.work);
      if (maybeClip(model.bake, other)) name = other;
    }
    // Quick enough, a walk is a run.
    m.steady = unit.moving
      ? m.steady + (unit.speed - m.steady) * (1 - Math.exp(-dt / GAIT_EASE))
      : 0;
    m.running = m.running ? m.steady > WALK_UNDER : m.steady > RUN_FROM;
    if (m.running && name === 'walk' && unit.kind !== U.samurai) name = 'run';
    if (m.running && name === 'haul') name = 'haulRun';
    // A few steps with it in the arms (render/carryOut.ts).
    if (unit.hands?.arms) {
      const arms = cradleClip(name, unit.count);
      if (arms && maybeClip(model.bake, arms)) name = arms;
    }
    // The shot itself reads as fighting for a moment: the kick, not a blow.
    if (name === 'fight' && m.loading >= 0 && m.loading < SHOT_SECONDS) {
      name = 'reload';
    }
    if (unit.kind === U.samurai) {
      // The horse, and then the rider where its back has got to.
      const horse = this.#horse(unit, m, dt);
      this.#coat(unit.id).ridden.add(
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
    if (struck >= 0 && struck < JOLT_SECONDS && !dead) {
      body = this.#jolted(
        body,
        JOLT_SECONDS - struck,
        unit.kind === U.samurai ? SADDLE_PIVOT : 0,
      );
    }
    if (dead && unit.kind !== U.samurai) {
      // Each falls a little turned from the next.
      const turn =
        THREE.MathUtils.degToRad(FALL_TURN) *
        (((unit.id * 0.7548776662) % 1) * 2 - 1) *
        Math.min(1, m.dead / FALL);
      this.#local.makeRotationY(turn);
      body = this.#body.multiplyMatrices(body, this.#local);
    }
    const clip = clipOf(model.bake, name);
    if (name === 'fight' && m.rider.clip !== clip.name) {
      // Into the fight on the blow, not part way through whatever came
      // before it.
      m.rider.phase = fightLands(unit.kind) - FIRST_BLOW / clip.duration;
    }
    // The stride lengthens with the pace, between the two baked.
    const long = unit.moving ? clipsOf(model.bake).long.get(name) : undefined;
    if (long) {
      const wanted = longShare(name as GaitName, m.steady);
      m.rider.long =
        m.rider.long < 0
          ? wanted
          : m.rider.long +
            (wanted - m.rider.long) * (1 - Math.exp(-dt / STRIDE_EASE));
    }
    const share = long ? m.rider.long : 0;
    // Where in this same clip it was, for the blows that land in this frame.
    const from = m.rider.clip === clip.name ? m.rider.phase : null;
    play(
      m.rider,
      clip,
      dt,
      unit.moving
        ? (unit.speed * dt) / (cycleTiles(name, share) ?? 1)
        : dt / clip.duration,
      dead
        ? m.dead / FALL
        : name === 'reload'
          ? Math.max(0, m.loading) / clip.duration
          : name === 'stoop'
            ? heldAt(unit.hands?.stoop ?? 0, STOOP_SECONDS)
            : name === 'hoist' || name === 'cradleHoist'
              ? heldAt(unit.hands?.hoist ?? 0, HOIST_SECONDS)
              : undefined,
      long,
      share,
      // The hands are on the load in both as it changes hands: one pose.
      HELD.has(name) && HELD.has(m.rider.clip),
    );
    if (from !== null && watched && !unit.moving) {
      this.#blow(unit, key, name, from, m.rider.phase, world);
    }
    const heard =
      name === 'work' ? HEARD[workStyle(key) as LandStyle] : undefined;
    m.beat = heard === undefined ? undefined : m.rider.phase - heard;
    // A rider's walk is the horse's: it keeps the horse's time.
    if (unit.kind === U.samurai && unit.moving) m.rider.phase = m.horse.phase;
    if (name === 'fight') {
      // Blow by blow, one or the other: a line does not strike as one.
      const other = maybeClip(model.bake, 'fight2');
      const round = Math.floor(m.rider.phase);
      if (other && hash2(unit.id, round) < 0.45) {
        m.rider.row = frameAt(other, m.rider.phase);
        m.rider.shown = other;
      }
    }
    // A hit is flinched at, over a fight or anything standing, when the
    // second row is free.
    const flinching =
      !dead &&
      !unit.moving &&
      struck >= 0 &&
      struck < FLINCH &&
      m.rider.fade === 0 &&
      (name === 'fight' ||
        (name !== 'reload' && name !== 'brace' && !isSoldier(unit.kind)));
    if (flinching) {
      const hit = maybeClip(model.bake, 'hit');
      if (hit) {
        m.rider.fadeRow = hit.start;
        m.rider.fade = FLINCH_MOST * knocked(struck / FLINCH);
      }
    }
    if (unit.moment !== undefined) {
      // A moment of 1 is the end of what plays once, not the start again.
      m.rider.row = frameAt(clip, heldPhase(unit.moment, clip.frames));
      m.rider.fade = 0;
    }
    crowd.add(body, unit.tint, m.rider.row, m.rider.fadeRow, m.rider.fade);
    if (dead) return;
    if (
      (name === 'fight' || name === 'fight2') &&
      isSoldier(unit.kind) &&
      !unit.aloft
    ) {
      const {shown, shownPhase, fade} = m.rider;
      const held = unit.moment;
      this.#streaks.blow(
        model.geometry,
        model.bake,
        held === undefined && shown ? shown : clip,
        held ?? shownPhase,
        body,
        1 - fade,
      );
    }
    if (unit.kind === U.samurai) {
      this.#rein(model, m, world, body, unit.tint);
    }
    const smoke = m.loading - SHOT_KICK;
    if (unit.kind === U.musketeer && smoke >= 0 && smoke < SMOKE_LIFE) {
      this.#shot(model, m, body, unit.id, smoke);
    } else m.smoke = null;
    const laden = unit.good !== NO_GOOD && unit.count > 0;
    if (!laden && !unit.secondCount) {
      m.carried.length = 0;
      return;
    }
    if (laden && unit.good === Good.horse) {
      this.#lead(unit, this.#horse(unit, m, dt), world, LED_ASIDE, LED_BEHIND);
    } else {
      this.#carried(unit, model, m, body, goods);
    }
    if (unit.leads !== undefined) {
      // The rope is in the left hand.
      boneMatrixAt(model.bake, model.hand, m.rider.row, this.#bone);
      this.#hands.set(
        unit.leads,
        model.handAt.clone().applyMatrix4(this.#bone).applyMatrix4(body),
      );
    }
  }

  /** What a hit throws off whoever took it, back at whoever struck, whom it
   * faces: sparks off armour, dust out of cloth. */
  #struck(unit: UnitSeen): void {
    const {middle} = this.heights(unit.kind);
    const ahead = STRUCK_AHEAD / METRES_PER_TILE;
    this.effects?.spray(
      isSoldier(unit.kind) ? 'steel' : 'cloth',
      unit.x + Math.sin(unit.heading) * ahead,
      unit.floor + middle * 1.3,
      unit.z + Math.cos(unit.heading) * ahead,
      unit.heading + Math.PI,
      unit.floor,
    );
  }

  /** What the blows of `clip` that land between two of its phases throw off:
   * a trade's work, or a soldier's at a wall. */
  #blow(
    unit: UnitSeen,
    key: string,
    clip: string,
    from: number,
    to: number,
    world: THREE.Matrix4,
  ): void {
    if (!this.effects) return;
    const blows = clip.startsWith('work')
      ? blowsOf(workStyles(key)[Math.max(0, Number(clip.slice(4)) - 1)])
      : undefined;
    const wall = clip === 'fight' && unit.atWall === true;
    const lands = blows?.lands ?? (wall ? [fightLands(unit.kind)] : []);
    if (!lands.some(moment => passes(from, to, moment))) return;
    const at = this.#end.set(...(blows?.at ?? WALL_BLOW)).applyMatrix4(world);
    this.effects.spray(
      blows?.throws ?? 'splinters',
      at.x,
      at.y,
      at.z,
      unit.heading,
      unit.floor,
    );
  }

  /** The smoke of a shot `age` seconds old, from the muzzle as the gun was
   * aimed: a flash, then a few puffs that swell, drift on, rise and thin,
   * where they were made. */
  #shot(
    model: PersonModel,
    m: Motion,
    body: THREE.Matrix4,
    id: number,
    age: number,
  ): void {
    if (!m.smoke) {
      // The muzzle: past the hand on the fore-end, along the aim.
      boneMatrixAt(model.bake, model.hand, m.rider.row, this.#bone);
      m.smoke = this.#end
        .copy(model.handAt)
        .applyMatrix4(this.#bone)
        .add(this.#at.set(0, 0, MUZZLE_AHEAD))
        .applyMatrix4(body)
        .clone();
      // Along the aim, in tiles a metre.
      m.aim.set(0, 0, 1).transformDirection(body).divideScalar(METRES_PER_TILE);
    }
    const u = age / SMOKE_LIFE;
    const side = this.#end.set(m.aim.z, 0, -m.aim.x);
    for (let i = 0; i < SMOKE_PUFFS && this.#puffs < MOST_PUFFS; i++) {
      const seed = hash2(id, i);
      // Blown out along the aim, slowing, spreading and rising as it goes.
      const out = (0.6 + 0.4 * i + 0.8 * seed) * (1 - (1 - u) ** 3);
      const at = this.#at
        .copy(m.smoke)
        .addScaledVector(m.aim, out)
        .addScaledVector(side, (seed - 0.5) * 0.9 * u);
      at.y += (0.7 * u * u + 0.08 * i * u) / METRES_PER_TILE;
      const size = (0.16 + 0.85 * Math.sqrt(u)) * (0.6 + 0.6 * seed);
      this.#local.compose(
        at,
        this.#turn.identity(),
        this.#scale.setScalar(size / METRES_PER_TILE),
      );
      const n = this.#puffs++;
      this.#smoke.setMatrixAt(n, this.#local);
      const flash = i === 0 && age < 0.07;
      this.#smoke.setColorAt(n, flash ? FLASH : SMOKE_GREY);
      this.#smokeFade.setX(n, flash ? 0.9 : 0.5 * (1 - u) ** 1.6);
    }
  }

  /** A body rocked back by a blow, `left` seconds of the jolt to go. */
  #jolted(body: THREE.Matrix4, left: number, pivot: number): THREE.Matrix4 {
    const back = JOLT * knocked(1 - left / JOLT_SECONDS);
    this.#local.makeRotationX(-back);
    // About a point this high.
    this.#local.setPosition(
      0,
      pivot * (1 - Math.cos(back)),
      pivot * Math.sin(back),
    );
    return this.#body.multiplyMatrices(body, this.#local);
  }

  /** A horse that is being brought along, walking in step with `playing`. */
  #lead(
    unit: UnitSeen,
    playing: Playing,
    world: THREE.Matrix4,
    aside: number,
    behind: number,
    /** Which of those this unit leads, from 1. */
    nth = 1,
  ): void {
    this.#local.makeTranslation(aside, 0, -behind).premultiply(world);
    // Led off from where it stood in the stack, and back into its place
    // there, as it stands in it: looking out from the wall.
    const hands = unit.hands;
    const slot = hands?.slots[nth - 1];
    if (slot && hands!.lift > 0) {
      this.#local.decompose(this.#at, this.#turn, this.#scale);
      this.#at.lerp(this.#from.set(slot.x, slot.y, slot.z), hands!.lift);
      this.#lying.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, slot.turn);
      this.#turn.slerp(this.#lying, hands!.lift);
      this.#local.compose(this.#at, this.#turn, this.#scale);
    }
    this.#horses[GOOD_COAT]!.loose.add(
      this.#local,
      unit.tint,
      playing.row,
      playing.fadeRow,
      playing.fade,
    );
  }

  dispose(): void {
    // The bake textures and the geometry they were copied from are the
    // kit's, which every view shares.
    for (const crowd of this.#crowds()) crowd.dispose();
    this.#boats.release();
    this.#reins.release();
    this.#arrows.release();
    this.#streaks.dispose();
    this.#smoke.geometry.dispose();
    (this.#smoke.material as THREE.Material).dispose();
    this.#smoke.dispose();
    for (const material of this.#materials) material.dispose();
  }

  #crowds(): WalkerCrowd[] {
    return [
      ...[...this.#people.values()].flat(),
      ...this.#horses.flatMap(c => [c.ridden, c.bare, c.loose]),
    ];
  }

  /** The horses of the coat that goes with a number, its own for good. */
  #coat(id: number): HorseCrowds {
    return this.#horses[coatOf(id, this.#horses.length)]!;
  }

  #horse(unit: UnitSeen, m: Motion, dt: number): Playing {
    const {bake} = this.kit.horses;
    const dead = unit.action === UnitAction.dead;
    if (m.pace < 2 && unit.speed > HORSE_UP[m.pace]!) m.pace++;
    else if (m.pace > 0 && unit.speed < HORSE_DOWN[m.pace - 1]!) m.pace--;
    const gait: HorseGaitName = unit.ability
      ? 'Gallop'
      : (['Walk', 'Trot', 'Gallop'] as const)[m.pace]!;
    const name = dead
      ? 'Death'
      : unit.moving
        ? gait
        : unit.action === UnitAction.fight
          ? 'Fight'
          : 'Idle';
    const clip = clipOf(bake, name);
    play(
      m.horse,
      clip,
      dt,
      unit.moving ? (unit.speed * dt) / horseStride(gait) : dt / clip.duration,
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
    boneMatrixAt(horses.bake, horses.back, row, this.#bone);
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
    this.#coat(unit.id).bare.add(
      world,
      unit.tint,
      horse.row,
      horse.fadeRow,
      horse.fade,
    );
    if (unit.action === UnitAction.dead) return;
    if (unit.led) {
      // Where the rope is made fast: under the chin, between the bit's ends.
      boneMatrixAt(horses.bake, horses.head, horse.row, this.#bone);
      this.#bits.set(
        unit.id,
        horses.bit.clone().setX(0).applyMatrix4(this.#bone).applyMatrix4(world),
      );
    }
    if (!unit.cargo) return;
    boneMatrixAt(horses.bake, horses.back, horse.row, this.#bone);
    this.#bone.premultiply(world);
    // One for one, whatever the goods: round the places on the saddle, and
    // then on top of what is there.
    const high = horses.packs.map(() => 0);
    let n = 0;
    for (const [good, count] of goodEntries(unit.cargo)) {
      const step = goods.art(good).pile.step * METRES_PER_TILE;
      for (let i = 0; i < count; i++, n++) {
        const place = n % horses.packs.length;
        // Along the horse, not across it.
        this.#local.makeRotationY(Math.PI / 2).setPosition(0, high[place]!, 0);
        this.#local.premultiply(horses.packs[place]!).premultiply(this.#bone);
        high[place]! += step;
        this.#set(good, this.#local, goods);
      }
    }
  }

  /** A length of rein or rope between two points. */
  #strap(from: THREE.Vector3, to: THREE.Vector3, tint: THREE.Color): void {
    const along = this.#scale.copy(to).sub(from);
    const length = along.length();
    if (length === 0) return;
    this.#turn.setFromUnitVectors(
      THREE.Object3D.DEFAULT_UP,
      along.divideScalar(length),
    );
    this.#local.compose(
      from,
      this.#turn,
      this.#scale.set(1 / METRES_PER_TILE, length, 1 / METRES_PER_TILE),
    );
    this.#reins.add(this.#local, tint);
  }

  /** One good, whose own place (in metres) `matrix` gives: its geometry is
   * in tiles. */
  #set(good: GoodId, matrix: THREE.Matrix4, goods: GoodsLayer): void {
    matrix.scale(this.#scale.setScalar(METRES_PER_TILE));
    goods.add(good, matrix);
  }

  /** Takes a good's place on its carrier, as drawn, `back` of the way to
   * where it lies in the pile, at its true size and as it lies there. */
  #fromPile(matrix: THREE.Matrix4, slot: PileSlot, back: number): void {
    matrix.decompose(this.#at, this.#turn, this.#scale);
    this.#at.lerp(this.#from.set(slot.x, slot.y, slot.z), back);
    this.#lying.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, slot.turn);
    this.#turn.slerp(this.#lying, back);
    this.#scale.lerp(this.#from.setScalar(1), back);
    matrix.compose(this.#at, this.#turn, this.#scale);
  }

  /**
   * Takes a good's place on its carrier, as drawn, to where the hoist has
   * it: in the hand that holds it, the hand on top of it, until that lets
   * it go on to its place; and as it lay in the pile until it is turned to
   * the way it is carried, which a `long` thing does by way of pointing
   * ahead, past the head. `tall` is its height, in tiles, and `sunk` how
   * far under its place it comes to rest, until it is drawn as carried.
   */
  #inHand(
    matrix: THREE.Matrix4,
    hands: Hands,
    slot: PileSlot,
    model: PersonModel,
    playing: Playing,
    body: THREE.Matrix4,
    tall: number,
    long: boolean,
    sunk: number,
  ): void {
    const on = settled(hands.hoist);
    const round = turned(hands.hoist);
    matrix.decompose(this.#at, this.#turn, this.#scale);
    if (on < 1) {
      this.#at.y -= sunk;
      // Where the wrist is drawn: the two rows blended, as the shader does.
      const {bone, at, aside} = model.hold;
      boneMatrixAt(model.bake, bone, playing.row, this.#grip);
      if (playing.fade > 0) {
        boneMatrixAt(model.bake, bone, playing.fadeRow, this.#tilt);
        const a = this.#grip.elements;
        const b = this.#tilt.elements;
        for (let i = 0; i < 12; i++) a[i]! += (b[i]! - a[i]!) * playing.fade;
      }
      this.#from.copy(at).applyMatrix4(this.#grip);
      this.#from.x += aside * (1 - round);
      this.#from.y -= tall * METRES_PER_TILE;
      this.#at.lerp(this.#from.applyMatrix4(body), 1 - on);
      this.#scale.lerp(this.#from.setScalar(1), 1 - on);
      if (sunk > 0) {
        const fit = 1 - (1 - TUB_FIT) * Math.max(0, (round - 0.6) / 0.4);
        this.#scale.x *= fit;
        this.#scale.z *= fit;
      }
    }
    this.#lying.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, slot.turn);
    this.#turn.slerp(this.#lying, 1 - round);
    if (long && round > 0 && round < 1) {
      const aside = (Math.sign(model.hold.aside) * Math.PI) / 2;
      this.#lying.setFromAxisAngle(
        THREE.Object3D.DEFAULT_UP,
        aside * Math.sin(Math.PI * round),
      );
      this.#turn.premultiply(this.#lying);
    }
    matrix.compose(this.#at, this.#turn, this.#scale);
  }

  /** What is on the boat's deck, one for one: round the four places on it,
   * and then on top of what is there. */
  #aboard(cargo: GoodAmounts, world: THREE.Matrix4, goods: GoodsLayer): void {
    const high = [0, 0, 0, 0];
    let n = 0;
    for (const [good, count] of goodEntries(cargo)) {
      const art = goods.art(good);
      for (let i = 0; i < count; i++, n++) {
        const place = n % DECK_PLACES.length;
        const [x, z] = DECK_PLACES[place]!;
        // Lying fore and aft.
        this.#local
          .makeRotationY(Math.PI / 2)
          .setPosition(x, DECK_HEIGHT + high[place]!, z)
          .premultiply(world);
        high[place]! += art.pile.step * METRES_PER_TILE;
        this.#set(good, this.#local, goods);
      }
    }
  }

  /** The goods on a person, as many as are carried: one is one. Each stays
   * in its place as another is taken up or set down (placeCarried). */
  #carried(
    unit: UnitSeen,
    model: PersonModel,
    m: Motion,
    body: THREE.Matrix4,
    goods: GoodsLayer,
  ): void {
    const playing = m.rider;
    // Where the chest is drawn: the two rows blended, as the shader does.
    boneMatrixAt(model.bake, model.chest, playing.row, this.#bone);
    if (playing.fade > 0) {
      boneMatrixAt(model.bake, model.chest, playing.fadeRow, this.#tilt);
      const a = this.#bone.elements;
      const b = this.#tilt.elements;
      for (let i = 0; i < 12; i++) a[i]! += (b[i]! - a[i]!) * playing.fade;
    }
    this.#bone.premultiply(body);
    const look = unit.hands?.arms ? 'arms' : lookOf(model.key);
    const places = model.anchors[look];
    const inTub = look === 'tubs';
    const size = inTub ? IN_TUB : look === 'slings' ? IN_SLING : 1;
    const carried = placeCarried(unit, m.carried, places.length);
    /** How high what is already at each place stands, or for what hangs
     * from the cords, how far down it hangs. */
    const stacked = places.map(() => 0);
    const most = Math.min(MOST_CARRIED, carried.length);
    for (let n = 0; n < most; n++) {
      const load = carried[n];
      if (!load) continue;
      const art = goods.art(load.good);
      const shape = (inTub && art.tub) || art;
      const tall = shape.height * METRES_PER_TILE * size;
      // What goes into a tub stands in it as it lay in the pile, its top
      // where the top of the tub's load will be, and is then that load.
      const sunk =
        inTub && art.tub
          ? Math.min(TUB_DEEP, (art.height - art.tub.height) * size)
          : 0;
      // Round the places there are, then on top of what is there.
      const at = n % places.length;
      const level = Math.floor(n / places.length);
      // What hangs from the cords is held by its top, and a second hangs
      // under the first.
      const up = look === 'slings' ? -(stacked[at]! + tall) : stacked[at]!;
      stacked[at]! += tall;
      this.#local.makeRotationY(level % 2 === 0 ? 0 : STACK_TWIST);
      this.#local.setPosition(0, up, 0);
      if (art.slant > 0 && (look === 'frame' || look === 'back')) {
        this.#slanted(art.slant, shape.length * METRES_PER_TILE, tall, up);
      }
      this.#local.premultiply(places[at]!).premultiply(this.#bone);
      this.#local.scale(this.#scale.setScalar(METRES_PER_TILE * size));
      // In the hand, or between it and the pile: only the load that is
      // changing hands.
      const hands = load.handled && !unit.hands?.empty ? unit.hands : undefined;
      const slot = hands?.slots[load.k];
      const handled = !!slot && (hands!.hoist > 0 || hands!.taken < 1);
      if (handled) {
        this.#inHand(
          this.#local,
          hands!,
          slot,
          model,
          playing,
          body,
          art.height,
          // Into the arms it comes straight up, not round past the head.
          look !== 'arms' && art.length * METRES_PER_TILE > LONG,
          sunk,
        );
        if (hands!.taken < 1)
          this.#fromPile(this.#local, slot, 1 - hands!.taken);
      }
      // Until it is in its tub it is as it lay in the pile.
      if (inTub && !(handled && settled(hands!.hoist) < 1)) {
        goods.addInTub(load.good, this.#local);
      } else {
        goods.add(load.good, this.#local);
      }
    }
  }

  /** A long thing across the back from hip to over a shoulder, its low end
   * where the load rests. */
  #slanted(degrees: number, long: number, thick: number, up: number): void {
    const angle = THREE.MathUtils.degToRad(degrees);
    this.#local
      .makeTranslation(0, up + (Math.sin(angle) * long) / 2, 0)
      .multiply(this.#tilt.makeRotationZ(angle))
      .multiply(this.#tilt.makeTranslation(0, -thick / 2, 0));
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
    boneMatrixAt(horses.bake, horses.head, m.horse.row, this.#bone);
    for (const side of [1, -1]) {
      const bit = this.#at
        .copy(horses.bit)
        .setX(horses.bit.x * side)
        .applyMatrix4(this.#bone)
        .applyMatrix4(world);
      this.#strap(bit, hand, tint);
    }
  }
}
