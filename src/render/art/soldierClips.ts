/**
 * The soldiers' fighting: the ashigaru's long spear, the musketeer's
 * matchlock, and the samurai's sword from the saddle.
 */
import type {Mover} from './clips.ts';
import {handTo, mix, pulse, ramp, stance, vec} from './poseHelpers.ts';
import type {Rig} from './rig.ts';
import {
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
 * and `forward` move the hips over the back foot or the front. */
function spearStance(
  rig: Rig,
  back: number,
  forward: number,
  step: number,
): void {
  stance(rig, {
    hips: [0, -0.12 - 0.08 * forward, -0.1 * back + 0.42 * forward],
    yaw: -34 + 8 * back - 8 * forward,
    l: [0.02, 0.26 + 0.38 * forward, 0.06 * step],
    r: [-0.04, -0.24],
    toes: [-8, -48],
  });
}

/** On guard; drawn back, the weight on the back foot; driven out with a
 * step and a lunge, the point rising to the chest; held a moment, and
 * brought back to guard. */
export function thrust(rig: Rig, t: number, {tool}: Mover): void {
  const draw = ramp(t, 0.08, 0.36) * (1 - ramp(t, 0.38, 0.46));
  const out =
    blow(t, 0.38, THRUST_LANDS) * (1 - ramp(t, THRUST_LANDS + 0.08, 0.95));
  // The front foot steps as the spear goes.
  const step = Math.sin(Math.PI * ramp(t, 0.38, THRUST_LANDS));
  spearStance(rig, draw, out, step);
  rig.turn('spine_01', 'x', 7 - 7 * draw + 18 * out);
  rig.turn('spine_02', 'y', -12 * draw + 18 * out);
  rig.turn('neck_01', 'y', 28 - 6 * out);
  if (tool)
    spearFrom(rig, tool, 1.15 * out - 0.45 * draw, 0.98, 0.02 + 0.05 * out);
}

/**
 * The other blow of a long spear: lifted high, the weight going back, and
 * brought down on the man in front from above, the body thrown after it
 * with a step; then back to guard. It lands when the thrust does, so either
 * can follow the other.
 */
export function beat(rig: Rig, t: number, {tool}: Mover): void {
  const lift = ramp(t, 0.06, 0.4) * (1 - blow(t, 0.4, THRUST_LANDS));
  const down =
    blow(t, 0.4, THRUST_LANDS) * (1 - ramp(t, THRUST_LANDS + 0.1, 0.95));
  const step = Math.sin(Math.PI * ramp(t, 0.4, THRUST_LANDS));
  spearStance(rig, lift, 0.6 * down, step);
  rig.turn('spine_01', 'x', 7 - 9 * lift + 20 * down);
  rig.turn('spine_02', 'y', -6 * lift + 10 * down);
  rig.turn('neck_01', 'y', 28 - 4 * down);
  rig.turn('neck_01', 'x', -6 * lift);
  if (tool)
    spearFrom(
      rig,
      tool,
      0.35 * down - 0.2 * lift,
      0.98 + 0.3 * lift,
      0.02 + 0.85 * lift - 0.18 * down,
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
  const raised = ramp(t, 0.06, 0.5);
  const down = blow(t, 0.54, CLUB_LANDS);
  const back = ramp(t, CLUB_LANDS + 0.08, 1);
  // How far up the stock is: ready, over the shoulder, down past the blow.
  const up = mix(mix(mix(0.3, 1, raised), -0.15, down), 0.3, back);
  const cocked = raised * (1 - down);
  const thrown = down * (1 - back);
  clubStance(rig, cocked, thrown);
  rig.turn('spine_01', 'x', 6 - 10 * cocked + 24 * thrown);
  rig.turn('spine_02', 'y', 8 - 22 * cocked + 14 * thrown);
  rig.turn('neck_01', 'y', 14);
  if (tool) swingTool(rig, asClub(tool), STROKES.club, up);
}

/** The musketeer squared up to strike, the weight over the back foot as the
 * gun is drawn back and thrown on over the front with it. */
function clubStance(rig: Rig, cocked: number, thrown: number): void {
  stance(rig, {
    hips: [0, -0.1 - 0.06 * thrown, 0.04 - 0.08 * cocked + 0.24 * thrown],
    yaw: -16,
    l: [0.04, 0.3 + 0.1 * thrown],
    r: [-0.04, -0.18],
    toes: [-6, -34],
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
  const into = ramp(t, 0.06, 0.3);
  const drawn = ramp(t, 0.24, 0.52) * (1 - blow(t, 0.52, CLUB_LANDS));
  const out = blow(t, 0.52, CLUB_LANDS) * (1 - ramp(t, CLUB_LANDS + 0.1, 0.96));
  const back = ramp(t, 0.78, 1);
  clubStance(rig, drawn, out * 1.2);
  rig.turn('spine_01', 'x', 6 - 6 * drawn + 22 * out);
  rig.turn('spine_02', 'y', 8 - 26 * drawn + 22 * out);
  rig.turn('neck_01', 'y', 14);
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
  rig.turn('spine_02', 'x', -9 * kick);
  rig.turn('upperarm_l', 'x', -9 * kick);
  rig.turn('upperarm_r', 'x', -9 * kick);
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

/** The long sword raised back over the right shoulder, the body turned
 * with it; cut down and across past the horse's neck, leaning out over its
 * shoulder after the blade; and brought back. */
export function slash(rig: Rig, t: number): void {
  const raised = ramp(t, 0.05, 0.5);
  const cut = blow(t, 0.55, SLASH_LANDS);
  const back = ramp(t, SLASH_LANDS + 0.06, 1);
  const cocked = raised * (1 - cut);
  const through = cut * (1 - back);
  rig.turn('spine_02', 'y', -16 + 34 * cocked - 20 * through);
  rig.turn('spine_01', 'x', 14 - 14 * cocked + 18 * through);
  rig.turn('spine_01', 'z', 10 * through);
  rig.turn('upperarm_r', 'x', 34 - 104 * cocked + 34 * through);
  rig.turn('lowerarm_r', 'x', 20 - 50 * cocked + 14 * through);
}

/** The rider's other cut, which can follow the first: the sword taken
 * back across to the left shoulder, the body wound round with it, and swept
 * down and out to the right, unwinding; then back to where the first cut
 * starts. It lands when that one does. */
export function sweep(rig: Rig, t: number): void {
  const raised = ramp(t, 0.05, 0.5);
  const cut = blow(t, 0.55, SLASH_LANDS);
  const back = ramp(t, SLASH_LANDS + 0.06, 1);
  const cocked = raised * (1 - cut);
  const through = cut * (1 - back);
  rig.turn('spine_02', 'y', -16 + 40 * cocked - 36 * through);
  rig.turn('spine_01', 'x', 14 - 6 * cocked + 14 * through);
  rig.turn('spine_01', 'z', -8 * cocked + 12 * through);
  rig.turn('upperarm_r', 'x', 34 - 70 * cocked + 6 * through);
  rig.turn('upperarm_r', 'z', -SWEEP_ACROSS * cocked - 33 * through);
  rig.turn('lowerarm_r', 'x', 20 - 46 * cocked + 10 * through);
}

/** Degrees the sword arm is brought across the chest for the sweep. */
const SWEEP_ACROSS = 55;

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
    slash(rig, 0);
    rig.turn('spine_01', 'x', -14);
    rig.turn('spine_02', 'z', 8);
    rig.turn('neck_01', 'x', -12);
    rig.turn('upperarm_r', 'x', -20);
    return;
  }
  if (role === 'ashigaru') {
    spearStance(rig, 1, 0, 0);
    rig.shift(0, 0, -0.12);
    if (tool) spearFrom(rig, tool, -0.6, 1.06, 0.3);
  } else if (role === 'musketeer') {
    clubStance(rig, 1, 0);
    rig.shift(0, 0, -0.1);
    if (tool) swingTool(rig, asClub(tool), STROKES.club, 0.5);
  } else {
    stance(rig, {hips: [0, -0.06, -0.1], l: [0.02, 0.05], r: [-0.02, -0.2]});
  }
  rig.turn('spine_01', 'x', -16);
  rig.turn('spine_02', 'y', 10);
  rig.turn('neck_01', 'x', -18);
  rig.turn('neck_01', 'y', 12);
}
