import type {Mover, WorkStyle} from './clips.ts';
/**
 * Each trade at its work, over the design's own pose. What a trade has in its
 * hands stays in them: only a free hand gestures.
 */
import {handTo, mix, pulse, ramp, stance, vec} from './poseHelpers.ts';
import type {Rig} from './rig.ts';
import {
  between,
  placement,
  spotOn,
  STROKES,
  swingTool,
  wield,
} from './toolSwing.ts';

const TAU = Math.PI * 2;

/** Seconds one stroke, or one round, of each way of working takes. */
export function workSeconds(style: WorkStyle): number {
  switch (style) {
    case 'hammer':
      return 0.9;
    case 'chop':
    case 'pick':
      return 1.4;
    case 'dig':
      return 1.8;
    case 'pound':
      return 1.2;
    case 'reap':
      return 1.6;
    case 'dip':
      return 2.4;
    case 'plant':
      return 3.2;
    case 'tend':
      return 3.6;
    case 'trade':
    case 'pray':
    case 'purify':
      return 4.8;
    case 'read':
      return 4;
  }
}

/** 0 to 1 and back: a rest on the last blow, up by `rise` of the cycle, hung
 * there a moment, and down faster and faster to land as the cycle ends. */
function strike(t: number, rise: number): number {
  const fall = Math.max(0, (t - rise - 0.08) / (1 - rise - 0.08));
  return ramp(t, 0.14, rise) * (1 - fall * fall);
}

/** One foot forward, as one stands to swing. */
export function stride(rig: Rig): void {
  rig.turn('thigh_l', 'x', -22);
  rig.turn('calf_l', 'x', 20);
  rig.turn('thigh_r', 'x', 14);
  rig.turn('calf_r', 'x', 10);
  rig.shift(0, -0.06, 0);
}

/** The whole body behind a swing: back over the rear foot and tall with the
 * tool up, dropped over the front one as it comes down. */
function swinging(rig: Rig, up: number, drop: number): void {
  stance(rig, {
    hips: [0, -0.04 - drop * (1 - up), -0.08 * up + 0.06 * (1 - up)],
    yaw: -10 * up + 6 * (1 - up),
    l: [0.06, 0.24],
    r: [-0.06, -0.2],
    toes: [0, -30],
  });
}

/** Knees bent and the hips lowered by `drop` metres. */
function crouch(rig: Rig, drop: number, bend: number): void {
  rig.shift(0, -drop, 0);
  for (const side of ['l', 'r'] as const) {
    rig.turn(`thigh_${side}`, 'x', -bend);
    rig.turn(`calf_${side}`, 'x', bend * 1.9);
    rig.turn(`foot_${side}`, 'x', -bend * 0.9);
  }
}

/** Down on the right knee, the left foot forward. */
function kneel(rig: Rig, u: number): void {
  stance(rig, {
    hips: [0, -0.44 * u, -0.04 * u],
    l: [0.03 * u, 0.24 * u],
    r: [-0.02 * u, -0.34 * u, 0.04 * u],
    toes: [0, 0],
  });
}

function bendOver(rig: Rig, back: number, headUp = back * 0.45): void {
  rig.turn('spine_01', 'x', back * 0.65);
  rig.turn('spine_02', 'x', back * 0.35);
  rig.turn('neck_01', 'x', -headUp);
}

/**
 * Hammering with one hand: raised out beside the ear, clear of the face, and
 * brought down so that the head lands on the work. A smith holds his on the
 * anvil with the left hand; a builder strikes at knee height before him.
 */
function hammering(rig: Rig, t: number, {tool, swing}: Mover): void {
  // Raised slowly, down fast, and a moment's rest on the blow.
  const up = t < 0.62 ? ramp(t, 0.12, 0.62) : 1 - ramp(t, 0.62, 0.8);
  const hand = rig.where('hand_l');
  const turned = rig.quaternion('hand_l');
  stance(rig, {hips: [0, -0.1, 0], l: [0.04, 0.16], r: [-0.04, -0.12]});
  bendOver(rig, 28 - 14 * up, 6);
  rig.turn('spine_02', 'y', -14 * up);
  let work = vec(-0.06, 0.5, 0.56);
  if (!swing.l) {
    // What the left hand holds stays still over the anvil, as the design
    // has it, only lower.
    const anvil = hand.add(vec(-0.04, -0.2, 0));
    handTo(rig, 'l', anvil);
    rig.face('hand_l', turned);
    work = rig.where('hand_l').add(vec(-0.12, -0.02, 0.36));
  }
  if (!tool?.shape.head) return;
  const shoulder = rig.where('upperarm_r');
  const down = placement(tool, vec(0, 0, 0), [0.2, -0.45, 0.87], [0, -1, -0.5]);
  // The hand goes where that puts the face on the work.
  down.at = work.sub(spotOn(rig, tool, down, tool.shape.head));
  const raised = placement(
    tool,
    shoulder.add(vec(-0.19, 0.05, 0.12)),
    [-0.3, 0.86, -0.4],
    [0, 0.4, 0.9],
  );
  wield(rig, tool, between(down, raised, up), false);
}

/**
 * Reaping bent right over: the left hand takes a bunch of stalks low down,
 * the sickle comes round them and is drawn in, and the bunch is lifted.
 */
function reaping(rig: Rig, t: number, {tool}: Mover): void {
  const cut = ramp(t, 0.3, 0.55);
  const lift = pulse(t, 0.58, 0.74, 0.82, 1);
  stance(rig, {
    hips: [0, -0.26 + 0.06 * lift, -0.14],
    l: [0.08, 0.16],
    r: [-0.08, -0.06],
    toes: [10, -14],
  });
  bendOver(rig, 64 - 24 * lift, 38);
  rig.turn('spine_02', 'y', mix(-14, 16, cut) * (1 - lift));
  // The stalks, in front of the left foot.
  const bunch = vec(0.08, 0.28 + 0.34 * lift, 0.56 - 0.1 * lift);
  handTo(rig, 'l', bunch, 1, vec(1, 0.2, 0));
  if (!tool) return;
  const out = placement(
    tool,
    vec(-0.4, 0.34, 0.42),
    [0.2, -0.1, 1],
    [1, 0, -0.2],
  );
  const drawn = placement(
    tool,
    vec(-0.14, 0.24, 0.28),
    [0.9, -0.08, 0.45],
    [0.45, 0, -0.9],
  );
  wield(rig, tool, between(out, drawn, cut * (1 - ramp(t, 0.86, 1))), false);
}

/** Kneeling at the fire: raking at it, feeding it, and sitting back to
 * look. */
function tending(rig: Rig, t: number, {swing}: Mover): void {
  const back = pulse(t, 0.68, 0.76, 0.9, 1);
  const rake = Math.sin(t * TAU * 4) * (1 - back);
  kneel(rig, 1);
  bendOver(rig, 38 + 6 * rake - 30 * back, 14 + 4 * back);
  rig.turn('spine_02', 'y', 8 * rake);
  rig.turn('head', 'y', 18 * back);
  if (swing.r) {
    handTo(
      rig,
      'r',
      vec(-0.12, 0.38 + 0.2 * back, 0.55 + 0.13 * rake - 0.3 * back),
    );
  }
  if (swing.l) {
    // On the knee, and up to wipe the brow as he sits back.
    handTo(rig, 'l', vec(0.2, 0.62, 0.24));
    handTo(rig, 'l', rig.where('head').add(vec(0.07, 0.1, 0.17)), back);
  }
}

/** Setting a young tree in the ground and firming the earth round it. */
function planting(rig: Rig, t: number): void {
  const down = pulse(t, 0.05, 0.3, 0.75, 0.95);
  const pat =
    pulse(t, 0.38, 0.45, 0.68, 0.74) * Math.max(0, Math.sin(t * TAU * 8));
  const upright = rig.quaternion('hand_l');
  kneel(rig, down);
  bendOver(rig, 46 * down, 22 * down);
  handTo(rig, 'l', vec(0.12, 0.26 + 0.07 * pat, 0.56), down, vec(1, 0.2, 0));
  // The tree stays standing, whatever the arm does.
  rig.face('hand_l', upright);
}

/** The powder miller's pestle, which stands upright in the right hand:
 * lifted with both hands and let fall into the mortar. */
function pounding(rig: Rig, t: number): void {
  const up = strike(t, 0.7);
  const upright = rig.quaternion('hand_r');
  const hand = rig.where('hand_r');
  stance(rig, {
    hips: [0, -0.1 + 0.08 * up, 0],
    l: [0.06, 0.12],
    r: [-0.06, -0.12],
  });
  bendOver(rig, 22 - 20 * up, 4);
  const grip = hand.add(vec(0.2, -0.02 + 0.26 * up, 0.12));
  handTo(rig, 'r', grip, 1);
  rig.face('hand_r', upright);
  handTo(rig, 'l', rig.where('hand_r').add(vec(0.09, 0.13, 0.01)));
}

/** A merchant over his wares: a hand held out to them, a point made, a
 * nod and a small bow. */
function trading(rig: Rig, t: number, {swing}: Mover): void {
  const offer = pulse(t, 0.02, 0.14, 0.34, 0.44);
  const count = pulse(t, 0.44, 0.54, 0.68, 0.76);
  const bow = pulse(t, 0.78, 0.86, 0.9, 1);
  const beat = Math.sin(t * TAU * 9);
  rig.shift(0.025 * Math.sin(t * TAU), 0, 0);
  rig.turn('spine_01', 'x', 7 * offer + 24 * bow);
  rig.turn('spine_02', 'y', -16 * offer + 14 * count);
  rig.turn('neck_01', 'x', 8 * bow + 5 * Math.max(0, beat) * (offer + count));
  rig.turn('head', 'y', 18 * offer - 14 * count);
  if (swing.l) {
    handTo(rig, 'l', vec(0.5, 1.06 + 0.03 * beat, 0.36), offer);
    handTo(rig, 'l', vec(0.14, 1.22 + 0.05 * beat, 0.4), count);
  }
  if (swing.r) {
    handTo(
      rig,
      'r',
      vec(-0.36, 1.12 - 0.03 * beat, 0.44),
      Math.max(offer * 0.7, count),
    );
  }
}

/** The shrine's priest waving the paper wand to one side and the other over
 * what is to be purified, then bowing deep. */
function purifying(rig: Rig, t: number): void {
  const raise = pulse(t, 0.02, 0.16, 0.55, 0.66);
  const sweep = Math.sin(ramp(t, 0.14, 0.58) * TAU * 2) * raise;
  const bow = pulse(t, 0.66, 0.78, 0.9, 1);
  rig.turn('spine_01', 'x', 34 * bow);
  rig.turn('neck_01', 'x', 12 * bow);
  rig.turn('spine_02', 'y', 18 * sweep);
  rig.turn('spine_02', 'z', -8 * sweep);
  handTo(rig, 'r', vec(-0.2 + 0.34 * sweep, 1.5, 0.42), raise);
  rig.turn('hand_r', 'z', -38 * sweep);
}

/** A monk at his sutra: swaying as he chants, the ringed staff lifted and
 * struck on the ground, and a deep bow. */
function praying(rig: Rig, t: number): void {
  const bow = pulse(t, 0.55, 0.7, 0.82, 0.95);
  const knock =
    pulse(t, 0.12, 0.22, 0.24, 0.28) + pulse(t, 0.3, 0.4, 0.42, 0.46);
  rig.turn(
    'spine_01',
    'x',
    4 + 3 * Math.sin(t * TAU * 5) * (1 - bow) + 30 * bow,
  );
  rig.turn('neck_01', 'x', 14 + 8 * bow);
  rig.turn('upperarm_r', 'x', -14 * knock);
  // The staff stays upright as the arm lifts it, and as the back bows.
  rig.turn('hand_r', 'x', 14 * knock - 24 * bow);
}

/** Reading what is in the hands, and looking up to count it over. */
function reading(rig: Rig, t: number): void {
  const look = pulse(t, 0.55, 0.65, 0.82, 0.92);
  rig.turn('spine_01', 'x', 8 - 6 * look);
  rig.turn('neck_01', 'x', 18 - 22 * look);
  rig.turn('head', 'y', 9 * Math.sin(t * TAU * 3) * (1 - look) + 26 * look);
}

export function working(rig: Rig, t: number, mover: Mover): void {
  const {work: style, tool} = mover;
  const wave = Math.sin(t * TAU);
  switch (style) {
    case 'chop':
    case 'pick': {
      // Up slowly, down fast.
      const up = strike(t, 0.68);
      swinging(rig, up, style === 'pick' ? 0.16 : 0.1);
      rig.turn('spine_01', 'x', (style === 'pick' ? 42 : 28) * (1 - up) - 12);
      rig.turn('spine_02', 'y', -30 * up + 14);
      rig.turn('neck_01', 'x', -14 * (1 - up) + 8 * up);
      rig.turn('neck_01', 'y', 26 * up - 8);
      if (tool) swingTool(rig, tool, STROKES[style], up);
      return;
    }
    case 'dig': {
      const up = strike(t, 0.68);
      swinging(rig, up, 0.16);
      rig.turn('spine_01', 'x', 42 - 26 * up);
      rig.turn('spine_02', 'y', 24 * up - 8);
      rig.turn('neck_01', 'x', -12);
      if (tool) swingTool(rig, tool, STROKES.dig, up);
      return;
    }
    case 'hammer':
      return hammering(rig, t, mover);
    case 'reap':
      return reaping(rig, t, mover);
    case 'pound':
      return pounding(rig, t);
    case 'dip': {
      // 0 with the net held out over the water, 1 with it in.
      const down = 0.5 + 0.5 * wave;
      const spine = 16 + 18 * down;
      const upper = -38 + 12 * down;
      const lower = 6;
      stride(rig);
      crouch(rig, 0.08 + 0.12 * down, 14 + 14 * down);
      rig.turn('spine_01', 'x', spine);
      rig.turn('neck_01', 'x', -spine * 0.5);
      rig.turn('upperarm_r', 'x', upper);
      rig.turn('lowerarm_r', 'x', lower);
      // About the wrist, the net from upright to out and down ahead: this
      // many degrees forward of upright, whatever the arm and back do.
      rig.turn('hand_r', 'x', 100 + 40 * down - spine - upper - lower);
      rig.turn('spine_02', 'y', 8 * Math.sin(t * TAU * 2));
      return;
    }
    case 'tend':
      return tending(rig, t, mover);
    case 'plant':
      return planting(rig, t);
    case 'trade':
      return trading(rig, t, mover);
    case 'purify':
      return purifying(rig, t);
    case 'pray':
      return praying(rig, t);
    case 'read':
      return reading(rig, t);
  }
}
