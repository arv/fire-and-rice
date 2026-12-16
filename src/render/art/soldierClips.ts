/**
 * The soldiers' fighting: the ashigaru's long spear, the musketeer's
 * matchlock, and the samurai's sword from the saddle.
 */
import {SPEAR_BUTT_UNDER} from '../../../tools/art/designs/units/ashigaru.ts';
import type {Mover} from './clips.ts';
import {handTo, mix, pulse, ramp, stance, vec} from './poseHelpers.ts';
import type {Rig} from './rig.ts';
import {
  aboveGround,
  between,
  placement,
  placementNow,
  putTool,
  spotOn,
  STROKES,
  strokePlacement,
  swingTool,
  takeHold,
  wield,
  type HeldTool,
  type Placement,
} from './toolSwing.ts';

const TAU = Math.PI * 2;

/** Seconds of each soldier's clips. A thrust, a blow with the gun and a cut
 * come about as often as the sim strikes; a reload takes as long as the
 * quicker of its two (VOLLEY_RELOAD_DRILLED_TICKS). */
export const THRUST_SECONDS = 1.2;
export const CLUB_SECONDS = 1.5;
export const SLASH_SECONDS = 1.3;
export const RELOAD_SECONDS = 5;

/** The share of the way through each blow that it lands: the spear's point
 * fully out, the stock down, the cut through. */
export const THRUST_LANDS = 0.5;
export const CLUB_LANDS = 0.66;
export const SLASH_LANDS = 0.68;

/** 0 before `from` and 1 at `to`, gathering speed all the way: a blow that
 * is quickest as it lands, and stops there. */
function blow(t: number, from: number, to: number): number {
  const u = Math.min(1, Math.max(0, (t - from) / (to - from)));
  return u * u;
}

/**
 * How much of a blow is out at `t`, landing at `lands`: thrown from `from`,
 * a little past its mark as it lands, held there to be seen until `until`,
 * and let go by `back`.
 */
function landed(
  t: number,
  from: number,
  lands: number,
  until: number,
  back: number,
): number {
  const past = 0.1 * pulse(t, lands - 0.02, lands, lands + 0.01, lands + 0.07);
  return (blow(t, from, lands) + past) * (1 - ramp(t, until, back));
}

/** The spear laid level from the right hip, `out` of the way through its
 * thrust, 0 on guard; both hands on it. */
function spearFrom(
  rig: Rig,
  tool: HeldTool,
  out: number,
  height: number,
  rise: number,
): void {
  // The rear hand drives the shaft on through the front one, so the point
  // goes out well past arm's length: a spearman's blow meets a man four or
  // five metres off, about where the sim has them fight.
  const grip = vec(-0.25 + 0.08 * out, height + 0.06 * out, -0.2 + 0.72 * out);
  wield(
    rig,
    tool,
    placement(tool, grip, [0.12 - 0.04 * out, rise, 1], [1, 0, 0]),
    true,
  );
}

/** The spearman's guard, from which both his blows start and to which
 * they come back: side on, the left foot forward, the weight low. `back`
 * and `forward` move the hips over the back foot or the front, and `lift` is
 * how high the front foot is, in metres. */
function spearStance(
  rig: Rig,
  back: number,
  forward: number,
  lift: number,
): void {
  stance(rig, {
    hips: [
      0.03 * back,
      -0.14 - 0.04 * back - 0.14 * forward,
      -0.17 * back + 0.5 * forward,
    ],
    yaw: -34 - 14 * back + 4 * forward,
    l: [0.04, 0.28 - 0.08 * back + 0.52 * forward, lift],
    // The back foot is dragged on after a lunge.
    r: [-0.08, -0.28 + 0.2 * forward],
    toes: [-8, -52],
  });
}

/** On guard; drawn back, the body wound up over the back foot and the front
 * one off the ground; driven out with a stamp and a long lunge, the point
 * rising to the chest; held there, and brought back to guard. */
export function thrust(rig: Rig, t: number, {tool}: Mover): void {
  const draw = ramp(t, 0.02, 0.3) * (1 - ramp(t, 0.42, 0.48));
  const out = landed(t, 0.41, THRUST_LANDS, 0.68, 0.96);
  spearStance(rig, draw, out, 0.14 * pulse(t, 0.14, 0.34, 0.43, THRUST_LANDS));
  rig.turn('spine_01', 'x', 8 - 16 * draw + 24 * out);
  rig.turn('spine_02', 'y', -24 * draw + 32 * out);
  rig.turn('neck_01', 'y', 28 + 30 * draw - 22 * out);
  rig.turn('neck_01', 'x', 8 * draw - 16 * out);
  if (tool)
    spearFrom(
      rig,
      tool,
      1.15 * out - 0.62 * draw,
      0.98 + 0.1 * draw - 0.05 * out,
      0.02 - 0.05 * draw + 0.08 * out,
    );
}

/**
 * The other blow of a long spear: swung up high, the weight going back and
 * the front knee up, and brought down on the man in front from above, the
 * body dropped after it with a stamp; then back to guard. It lands when the
 * thrust does, so either can follow the other.
 */
export function beat(rig: Rig, t: number, {tool}: Mover): void {
  const lift = ramp(t, 0.02, 0.32) * (1 - blow(t, 0.41, THRUST_LANDS));
  const down = landed(t, 0.41, THRUST_LANDS, 0.68, 0.96);
  spearStance(
    rig,
    lift,
    0.7 * down,
    0.2 * pulse(t, 0.12, 0.34, 0.43, THRUST_LANDS),
  );
  rig.turn('spine_01', 'x', 8 - 22 * lift + 32 * down);
  rig.turn('spine_02', 'y', -14 * lift + 18 * down);
  rig.turn('neck_01', 'y', 28 + 14 * lift - 10 * down);
  rig.turn('neck_01', 'x', 8 * lift - 20 * down);
  if (tool)
    spearFrom(
      rig,
      tool,
      0.4 * down - 0.1 * lift,
      0.98 + 0.42 * lift - 0.08 * down,
      0.02 + 1.7 * lift - 0.16 * down,
    );
}

/** Waiting: the feet planted wide, the spear standing on its butt at arm's
 * length and the other fist on the hip; the weight goes slowly from foot to
 * foot and the spear stays where it is. */
export function spearIdle(rig: Rig, t: number, {tool}: Mover): void {
  const over = Math.sin(t * TAU);
  // A metre up from the butt, where the design's wrist has it.
  const held = tool && heldAt(tool, [0, 0.998 - SPEAR_BUTT_UNDER, 0]);
  const planted = held && placementNow(rig, held);
  stance(rig, {
    hips: [0.035 * over, -0.045 - 0.008 * Math.abs(over), -0.01],
    yaw: -16,
    roll: 3 * over,
    l: [0.1, 0.08],
    r: [-0.06, -0.06],
    toes: [12, -34],
  });
  rig.turn('spine_01', 'z', -4.5 * over);
  rig.turn('spine_03', 'x', -4 + 1.8 * Math.sin(t * TAU * 2));
  rig.turn('neck_01', 'x', 4);
  rig.turn('head', 'y', 12 + 22 * Math.sin(t * TAU));
  onHip(rig);
  if (!held || !planted) return;
  planted.at.add(vec(-0.05, 0, 0.06));
  wield(rig, held, planted, false);
}

/** The same tool with the right hand at another place on it. */
function heldAt(
  tool: HeldTool,
  r: readonly [number, number, number],
): HeldTool {
  return {...tool, shape: {...tool.shape, holds: {...tool.shape.holds, r}}};
}

/** The rider waiting: upright and broad in the saddle, the sword held low and
 * out to the side, clear of the horse. */
export function riderIdle(rig: Rig, t: number, {tool}: Mover): void {
  const a = t * TAU;
  rig.turn('spine_01', 'x', -5);
  rig.turn('spine_03', 'x', -3 + 2 * Math.sin(a * 2));
  rig.turn('spine_02', 'y', -8 + 3 * Math.sin(a));
  rig.turn('neck_01', 'x', 6);
  rig.turn('head', 'y', 8 + 24 * Math.sin(a));
  if (!tool) return;
  const at = rig
    .where('upperarm_r')
    .add(vec(-0.28, -0.4 + 0.008 * Math.sin(a * 2), 0.14));
  wield(
    rig,
    tool,
    placement(tool, at, [-0.75, -0.18, 0.62], [0, -1, 0]),
    false,
  );
}

/** The left fist on the hip, the elbow out. */
function onHip(rig: Rig): void {
  const hip = rig.where('thigh_l').add(vec(0.13, 0.2, 0.06));
  handTo(rig, 'l', hip, 1, vec(1, 0.1, -0.5));
}

/** On the move: the spear sloped forward in the right hand, its point high
 * ahead and its butt behind, riding each step. Run after the stride. */
export function spearCarried(rig: Rig, t: number, {tool}: Mover): void {
  if (!tool) return;
  const step = Math.cos(t * TAU * 2 - 0.9);
  const hip = rig.where('thigh_r');
  wield(
    rig,
    tool,
    placement(
      tool,
      vec(hip.x - 0.2, hip.y + 0.17 + 0.015 * step, hip.z + 0.16),
      [-0.06, 0.95 + 0.05 * step, 1],
      [1, 0, 0],
    ),
    false,
  );
}

/** The spear wall: down on one knee, the butt low and the point raised to a
 * horse's chest, waiting. */
export function braced(rig: Rig, t: number, {tool}: Mover): void {
  const breath = Math.sin(t * TAU);
  stance(rig, {
    hips: [0, -0.46, -0.06],
    yaw: -26,
    l: [0.06, 0.36],
    r: [-0.08, -0.4, 0.04],
    toes: [-6, -50],
  });
  rig.turn('spine_01', 'x', 16 + breath);
  rig.turn('neck_01', 'y', 22);
  rig.turn('neck_01', 'x', -10);
  if (!tool) return;
  wield(
    rig,
    tool,
    placement(
      tool,
      vec(-0.26, 0.47 + 0.006 * breath, -0.16),
      [0.1, 0.3, 1],
      [1, 0, 0],
    ),
    true,
  );
}

/** Running at the enemy with the spear levelled at the hip. */
export function spearCharge(rig: Rig, t: number, {tool}: Mover): void {
  const bob = Math.abs(Math.cos(t * TAU));
  rig.turn('spine_01', 'x', 18);
  rig.turn('spine_02', 'y', -10 + 4 * Math.sin(t * TAU));
  rig.turn('neck_01', 'x', -14);
  if (tool) spearFrom(rig, tool, 0.28, 0.93 + 0.04 * bob, 0.06);
}

/** The gun held across the chest, muzzle up past the left shoulder. */
function atThePort(tool: HeldTool): Placement {
  return placement(
    tool,
    vec(-0.2, 1.05, 0.2),
    [0.6, 0.72, 0.28],
    [-0.5, 0.2, 0.85],
  );
}

/** Waiting: the gun stood on its butt by the right foot, the hand on its
 * barrel, the weight on one leg and the other knee slack. */
export function gunIdle(rig: Rig, t: number, {tool}: Mover): void {
  const over = Math.sin(t * TAU);
  stance(rig, {
    hips: [-0.05 + 0.012 * over, -0.035, 0],
    yaw: 12,
    roll: -5,
    l: [0.09, 0.14],
    r: [-0.02, -0.02],
    toes: [24, -14],
  });
  rig.turn('spine_01', 'z', 6 + over);
  rig.turn('spine_03', 'x', 3 + 1.6 * Math.sin(t * TAU * 2));
  rig.turn('head', 'y', -10 + 24 * Math.sin(t * TAU));
  onHip(rig);
  if (!tool) return;
  // Held by the barrel, well over the lock.
  const barrel = heldAt(tool, [0, 0.03, 0.66]);
  const stood = aboveGround(
    rig,
    tool,
    placement(tool, vec(-0.34, 0, 0.16), [-0.14, 1, -0.02], [0, 0.02, 1]),
  );
  stood.at = spotOn(rig, tool, stood, barrel.shape.holds.r);
  wield(rig, barrel, stood, false);
}

/** On the move: the gun slanting up across the chest in both hands, riding
 * each step. Run after the stride. */
export function gunCarried(rig: Rig, t: number, {tool}: Mover): void {
  if (!tool) return;
  const chest = rig.where('upperarm_l').lerp(rig.where('upperarm_r'), 0.5);
  const gun = atThePort(tool);
  const step = Math.cos(t * TAU * 2 - 0.9);
  gun.at.set(chest.x - 0.17, chest.y - 0.32 + 0.015 * step, chest.z + 0.26);
  wield(rig, tool, gun, true);
}

/** The gun the wrong way round, held by its barrel: the stock is what
 * strikes. */
function asClub(gun: HeldTool): HeldTool {
  return {
    ...gun,
    shape: {
      toHead: [0, 0, -1],
      edge: [0, 1, 0],
      holds: {r: [0, 0.04, 0.66], l: [0, 0.04, 0.84]},
    },
  };
}

/**
 * Clubbing with the stock, for what has come too close to shoot: both hands
 * on the barrel, held ready; up over the right shoulder, leaning back; down
 * with the weight thrown after it, and past; and ready again.
 */
export function clubStrike(rig: Rig, t: number, {tool}: Mover): void {
  const raised = ramp(t, 0.04, 0.42);
  const down = blow(t, 0.57, CLUB_LANDS);
  const back = ramp(t, CLUB_LANDS + 0.14, 1);
  // How far up the stock is: ready, over the shoulder, down past the blow.
  const up = mix(mix(mix(0.3, 1.1, raised), -0.18, down), 0.3, back);
  const cocked = raised * (1 - down);
  const thrown = landed(t, 0.57, CLUB_LANDS, CLUB_LANDS + 0.14, 1);
  clubStance(rig, cocked, thrown, 0.2 * pulse(t, 0.2, 0.44, 0.58, CLUB_LANDS));
  rig.turn('spine_01', 'x', 8 - 24 * cocked + 34 * thrown);
  rig.turn('spine_02', 'y', 8 - 38 * cocked + 24 * thrown);
  rig.turn('neck_01', 'y', 14 + 26 * cocked - 14 * thrown);
  rig.turn('neck_01', 'x', 12 * cocked - 20 * thrown);
  if (tool) swingTool(rig, asClub(tool), STROKES.club, up);
}

/** The musketeer squared up to strike, the weight over the back foot as the
 * gun is drawn back, the front one `lift` metres up, and thrown on over the
 * front with it. */
function clubStance(rig: Rig, cocked: number, thrown: number, lift = 0): void {
  stance(rig, {
    hips: [
      0,
      -0.12 - 0.02 * cocked - 0.12 * thrown,
      0.04 - 0.16 * cocked + 0.34 * thrown,
    ],
    yaw: -16 - 14 * cocked + 10 * thrown,
    l: [0.06, 0.3 - 0.06 * cocked + 0.24 * thrown, lift],
    r: [-0.08, -0.22 + 0.06 * thrown],
    toes: [-6, -38],
  });
}

/** Where a butt stroke drives the stock: straight out at the chest, the
 * gun level, from drawn back at the hip. */
const JAB = {
  down: {at: [-0.04, -0.12, 0.5], toHead: [0.08, 0.06, 1], edge: [0, 1, 0]},
  up: {at: [-0.16, -0.2, 0.02], toHead: [0.1, 0.3, 0.95], edge: [0, 1, 0]},
  bow: [-0.04, 0, 0],
} as const;

/**
 * The musketeer's other blow: the stock driven straight out into the man in
 * front, from the hip, with a lunge; then back to the same guard as the
 * club's, landing when it does, so either can follow the other.
 */
export function buttStroke(rig: Rig, t: number, {tool}: Mover): void {
  const into = ramp(t, 0.04, 0.26);
  const drawn = ramp(t, 0.16, 0.46) * (1 - blow(t, 0.57, CLUB_LANDS));
  const out = landed(t, 0.57, CLUB_LANDS, CLUB_LANDS + 0.14, 0.98);
  const back = ramp(t, 0.82, 1);
  clubStance(
    rig,
    drawn,
    out * 1.15,
    0.12 * pulse(t, 0.26, 0.48, 0.58, CLUB_LANDS),
  );
  rig.turn('spine_01', 'x', 8 - 14 * drawn + 26 * out);
  rig.turn('spine_02', 'y', 8 - 42 * drawn + 34 * out);
  rig.turn('neck_01', 'y', 14 + 30 * drawn - 20 * out);
  rig.turn('neck_01', 'x', 8 * drawn - 16 * out);
  if (!tool) return;
  const club = asClub(tool);
  const ready = strokePlacement(rig, club, STROKES.club, 0.3);
  // From guard to the hip, out, and back to guard.
  const jab = strokePlacement(rig, club, JAB, 1 - out);
  const gun = between(ready, jab, into * (1 - back));
  wield(rig, club, gun, true);
}

/** The left foot forward, as one stands to fire and to load. */
function loadingStance(rig: Rig): void {
  stance(rig, {
    hips: [0, -0.06, 0],
    l: [0.02, 0.18],
    r: [-0.02, -0.14],
    toes: [0, -20],
  });
}

/**
 * A shot and the loading after it, once through: the aim and its kick; the
 * gun grounded, muzzle up; powder from the flask at the hip into the
 * muzzle; the ball rammed home; and the gun brought up across the chest.
 * The design's own pose is the aim.
 */
export function reload(rig: Rig, t: number, {tool}: Mover): void {
  // The kick comes as the sim fires, give or take a tenth of a second.
  const kick = pulse(t, 0.012, 0.024, 0.03, 0.09);
  const lower = ramp(t, 0.13, 0.25);
  const port = ramp(t, 0.78, 0.9);
  loadingStance(rig);
  rig.turn('spine_01', 'x', -9 * kick);
  rig.turn('spine_02', 'x', -9 * kick);
  rig.turn('upperarm_l', 'x', -12 * kick);
  rig.turn('upperarm_r', 'x', -12 * kick);
  if (!tool) return;
  if (lower <= 0) return;
  const aim = placementNow(rig, tool);
  // The head bends to the work.
  const work = pulse(t, 0.2, 0.3, 0.76, 0.86);
  rig.turn('spine_01', 'x', 8 * work);
  rig.turn('neck_01', 'x', 10 * work);
  const grounded = placement(
    tool,
    vec(0.02, 0.22, 0.34),
    [0, 1, 0.18],
    [0, 0.18, -1],
  );
  const gun =
    port > 0
      ? between(grounded, atThePort(tool), port)
      : between(aim, grounded, lower);
  const barrel = vec(0, 0, 1).applyQuaternion(gun.turned);
  // The left hand slides up the barrel to hold it steady, and back to the
  // fore-end to carry it.
  const steady = mix(0.36, 0.72, lower * (1 - port));
  const leftAt = spotOn(rig, tool, gun, [0, 0.03, steady]);
  takeHold(rig, 'l', leftAt, barrel);
  const muzzle = spotOn(rig, tool, gun, [0, 0.05, 1.31]);
  const flask = vec(-0.28, 0.98, 0.1);
  const toFlask = pulse(t, 0.22, 0.28, 0.3, 0.36);
  const toMuzzle = pulse(t, 0.3, 0.38, 0.74, 0.8);
  // Four strokes of the ramrod.
  const ram =
    t > 0.46 && t < 0.74
      ? 0.5 - 0.5 * Math.cos(((t - 0.46) / 0.28) * TAU * 4)
      : 0;
  if (port < 1) {
    handTo(rig, 'r', gun.at, 1);
    handTo(rig, 'r', flask, toFlask);
    handTo(rig, 'r', muzzle.add(vec(-0.03, 0.04 + 0.2 * ram, 0)), toMuzzle);
  }
  if (port >= 1) takeHold(rig, 'r', gun.at, barrel);
  putTool(rig, tool, gun);
}

/** Where a rider's sword is at one moment of a cut: its grip from the right
 * shoulder, the way the blade points and the way its edge looks. */
type SwordAt = readonly [
  at: readonly [number, number, number],
  toHead: readonly [number, number, number],
  edge: readonly [number, number, number],
];

/** On guard: held low and out, past the horse's neck. */
const SWORD_GUARD: SwordAt = [
  [-0.3, -0.36, 0.22],
  [-0.5, -0.1, 0.86],
  [0, -1, 0],
];

/** Each cut as the sword goes: wound up, half way, and through. */
const SLASH: readonly [SwordAt, SwordAt, SwordAt] = [
  [
    [-0.26, 0.4, 0.02],
    [-0.5, 0.75, -0.42],
    [0.2, 0.5, 0.8],
  ],
  [
    [-0.3, 0.12, 0.44],
    [-0.35, 0.45, 0.82],
    [0, -0.85, 0.5],
  ],
  [
    [-0.3, -0.4, 0.26],
    [-0.6, -0.68, 0.42],
    [0, -0.5, -0.8],
  ],
];
const SWEEP: readonly [SwordAt, SwordAt, SwordAt] = [
  [
    [0.28, -0.06, 0.36],
    [0.8, 0.55, 0.22],
    [-0.3, 0.1, 1],
  ],
  [
    [-0.06, -0.08, 0.52],
    [-0.1, 0.16, 1],
    [-1, -0.1, 0],
  ],
  [
    [-0.48, -0.12, 0.1],
    [-0.94, -0.16, -0.1],
    [0, 0, -1],
  ],
];

/**
 * One cut from the saddle: the rider winds up, tall and turned, hangs there a
 * moment, and cuts, his whole back going after the blade; he holds it, and
 * comes back to guard. `turn` is how far the chest winds up, in degrees, and
 * `lean` how far out to the right he ends.
 */
function cutFrom(
  rig: Rig,
  t: number,
  {tool}: Mover,
  path: readonly [SwordAt, SwordAt, SwordAt],
  turn: number,
  lean: number,
): void {
  const raised = ramp(t, 0.02, 0.4);
  const cut = blow(t, 0.59, SLASH_LANDS);
  const back = ramp(t, SLASH_LANDS + 0.13, 1);
  const through = landed(t, 0.59, SLASH_LANDS, SLASH_LANDS + 0.13, 1);
  const cocked = raised * (1 - cut);
  const chest = turn * cocked - Math.sign(turn) * 20 * through;
  rig.turn('spine_01', 'x', 8 - 18 * cocked + 24 * through);
  rig.turn('spine_01', 'z', -6 * cocked + lean * through);
  rig.turn('spine_02', 'y', chest);
  rig.turn('neck_01', 'y', -0.7 * chest);
  rig.turn('neck_01', 'x', -6 + 14 * cocked - 14 * through);
  if (!tool) return;
  const shoulder = rig.where('upperarm_r');
  const at = ([from, toHead, edge]: SwordAt): Placement =>
    placement(tool, shoulder.clone().add(vec(...from)), toHead, edge);
  const guard = at(SWORD_GUARD);
  const [up, half, down] = path;
  let sword = between(guard, at(up), raised);
  if (cut > 0) {
    sword =
      cut < 0.5
        ? between(at(up), at(half), cut * 2)
        : between(at(half), at(down), cut * 2 - 1);
  }
  wield(rig, tool, between(sword, guard, back), false);
}

/** The long sword raised high over the right shoulder and cut down past the
 * horse's neck, the rider leaning far out after it. */
export function slash(rig: Rig, t: number, mover: Mover): void {
  cutFrom(rig, t, mover, SLASH, -26, 18);
}

/** The rider's other cut, which can follow the first: the sword taken across
 * to the left shoulder and swept round level to the right. It lands when that
 * one does. */
export function sweep(rig: Rig, t: number, mover: Mover): void {
  cutFrom(rig, t, mover, SWEEP, 34, 12);
}

/** Low over the horse's neck, the sword held out ahead, point first. */
export function rideDown(rig: Rig, t: number, {tool}: Mover): void {
  const a = t * TAU;
  rig.turn('spine_01', 'x', 24 + 3 * Math.sin(a * 2));
  rig.turn('spine_02', 'x', 9);
  rig.turn('spine_02', 'y', 10);
  rig.turn('neck_01', 'x', -24);
  if (!tool) return;
  const shoulder = rig.where('upperarm_r');
  wield(
    rig,
    tool,
    placement(
      tool,
      shoulder.add(vec(-0.2, -0.12 + 0.02 * Math.sin(a * 2), 0.46)),
      [-0.12, 0.12, 1],
      [0, -1, 0.1],
    ),
    false,
  );
}

/**
 * Taking a blow, held still: the head and chest snapped back, the shoulders
 * hunched, the weapon pulled in, the weight thrown onto the back foot. The
 * crowd blends it over whatever the soldier is doing for a moment
 * (peopleLayer.ts), so it is made from his fighting guard: the spearman's,
 * the musketeer's or the rider's.
 */
export function flinch(rig: Rig, mover: Mover): void {
  const {role, tool} = mover;
  if (role === 'rider') {
    slash(rig, 0, mover);
    rig.turn('spine_01', 'x', -26);
    rig.turn('spine_02', 'z', 14);
    rig.turn('neck_01', 'x', -20);
    rig.turn('upperarm_r', 'x', -20);
    return;
  }
  if (role === 'ashigaru') {
    spearStance(rig, 1, 0, 0);
    rig.shift(0, -0.04, -0.14);
    if (tool) spearFrom(rig, tool, -0.6, 1.06, 0.3);
  } else if (role === 'musketeer') {
    clubStance(rig, 1, 0);
    rig.shift(0, 0, -0.1);
    if (tool) swingTool(rig, asClub(tool), STROKES.club, 0.5);
  } else {
    stance(rig, {hips: [0, -0.06, -0.1], l: [0.02, 0.05], r: [-0.02, -0.2]});
  }
  rig.turn('spine_01', 'x', -24);
  rig.turn('spine_02', 'y', 22);
  rig.turn('neck_01', 'x', -12);
  rig.turn('neck_01', 'y', 18);
}
