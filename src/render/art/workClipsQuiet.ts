/**
 * The quiet trades at their work: the tea master at the hearth, the scribe at
 * the map, the priest before the gate and the monk in the temple yard. Small
 * work, so each is told by the whole body: kneeling, a deep bow, a wide sweep.
 *
 * A motion is made about the place its worker stands or kneels, which faces
 * +z. What it works on is a thing of the building's design, so where that
 * stands from the place is said here, and workClipsQuiet.test.ts holds the
 * designs to it.
 */
import * as THREE from 'three';
import type {Mover, WorkStyle} from './clips.ts';
import {
  fromChest,
  handTo,
  mix,
  pulse,
  ramp,
  stance,
  vec,
} from './poseHelpers.ts';
import type {Rig} from './rig.ts';
import {
  aboveGround,
  between,
  chokedTo,
  headAt,
  headFrom,
  placement,
  putTool,
  wield,
  type HeldTool,
} from './toolSwing.ts';

export type QuietStyle =
  | 'brew'
  | 'serve'
  | 'rinse'
  | 'write'
  | 'read'
  | 'reckon'
  | 'purify'
  | 'worship'
  | 'sweep'
  | 'pray';

const QUIET: ReadonlySet<WorkStyle> = new Set<QuietStyle>([
  'brew',
  'serve',
  'rinse',
  'write',
  'read',
  'reckon',
  'purify',
  'worship',
  'sweep',
  'pray',
]);

export function isQuiet(style: WorkStyle): style is QuietStyle {
  return QUIET.has(style);
}

type Triple = readonly [number, number, number];

/** Where the things worked on are, from the worker's place: to its left,
 * up from its floor, and ahead. */
export const QUIET_SPOTS = {
  /** The mouth of the kettle the tea master kneels at. */
  kettle: [0, 0.56, 0.62],
  /** The water of the basin the bowl is rinsed at. */
  basin: [0, 0.41, 0.62],
  /** The top of the map table the scribe kneels at, at its near edge. */
  table: [0, 0.4, 0.32],
  /** The ink stone on it. */
  ink: [-0.34, 0.43, 0.52],
} as const satisfies Record<string, Triple>;

const TAU = Math.PI * 2;
const SIDES = ['l', 'r'] as const;

export function quietSeconds(style: QuietStyle): number {
  switch (style) {
    case 'sweep':
      return 2.4;
    case 'reckon':
    case 'read':
      return 4;
    case 'brew':
    case 'rinse':
    case 'write':
    case 'purify':
      return 4.8;
    case 'serve':
    case 'worship':
    case 'pray':
      return 5.6;
  }
}

const spot = ([x, y, z]: Triple): THREE.Vector3 => vec(x, y, z);

/** How far the knees and the insteps are kept above the ground: the flesh
 * round the joints. */
const KNEE = 0.07;
const INSTEP = 0.05;

/** Kneeling on both knees and sitting back on the heels, the insteps flat
 * on the ground. The knees stay where the feet stood. */
export function seiza(rig: Rig): void {
  for (const side of SIDES) {
    const out = side === 'l' ? 1 : -1;
    rig.turn(`thigh_${side}`, 'x', -66);
    rig.turn(`thigh_${side}`, 'y', 7 * out);
    rig.turn(`calf_${side}`, 'x', 156);
    rig.turn(`foot_${side}`, 'x', 72);
  }
  const low = Math.min(
    ...SIDES.flatMap(side => [
      rig.where(`calf_${side}`).y - KNEE,
      rig.where(`foot_${side}`).y - INSTEP,
    ]),
  );
  const knee = rig.where('calf_l').z;
  rig.shift(0, -low, 0.22 - knee);
}

/** The back bent forward by `degrees` in all, the head let go with it or
 * held `headUp` degrees back. */
function bow(rig: Rig, degrees: number, headUp = 0): void {
  rig.turn('spine_01', 'x', degrees * 0.5);
  rig.turn('spine_02', 'x', degrees * 0.3);
  rig.turn('spine_03', 'x', degrees * 0.2);
  rig.turn('neck_01', 'x', -headUp);
}

/** A hand kept turned as the design has it, wherever the arm takes it: what
 * lies in it stays level. */
function level(rig: Rig, side: 'l' | 'r', as: THREE.Quaternion): void {
  rig.face(`hand_${side}`, as);
}

// The tea master.

/** Where the bowl is held, in the left hand over the lap. */
const BOWL = vec(0.14, 0.5, 0.36);

/**
 * Kneeling at the hearth: the ladle goes down into the kettle, comes up
 * full, and is emptied into the bowl held in the left hand; then he sits
 * back with it upright on the knee.
 */
function brewing(rig: Rig, t: number, {tool}: Mover): void {
  const reach = pulse(t, 0.04, 0.2, 0.34, 0.5);
  const dip = pulse(t, 0.16, 0.24, 0.3, 0.38);
  const pour = pulse(t, 0.52, 0.62, 0.76, 0.86);
  const over = pulse(t, 0.4, 0.54, 0.78, 0.9);
  const flat = rig.quaternion('hand_l');
  seiza(rig);
  bow(rig, 6 + 30 * reach + 8 * over, 10 * reach);
  rig.turn('spine_02', 'y', -8 * reach + 10 * over);
  rig.turn('head', 'y', 12 * over);
  handTo(rig, 'l', BOWL.clone().add(vec(0, 0.05 * over, 0)));
  level(rig, 'l', flat);
  if (!tool) return;
  const kettle = spot(QUIET_SPOTS.kettle);
  // Upright on the right knee, its cup up.
  const rest = headAt(rig, tool, vec(-0.2, 0.92, 0.2), [0, 1, 0.1], [0, 0, 1]);
  const down = headAt(
    rig,
    tool,
    kettle.clone().add(vec(0, 0.2 - 0.26 * dip, 0)),
    [0.25, -0.5, 1],
    [0, 1, 0],
  );
  // Over the bowl, and tipped so that it runs out.
  const above = rig.where('hand_l').add(vec(-0.02, 0.2, 0.02));
  const full = headAt(rig, tool, above, [1, -0.25, 0.5], [0, 1, 0]);
  const tipped = headAt(rig, tool, above, [1, -0.25, 0.5], [0.4, 0.5, -0.8]);
  let where = between(rest, down, reach);
  where = between(where, between(full, tipped, pour), over);
  wield(rig, tool, where, false);
}

/**
 * The bowl taken up in both hands, turned, and held out with a bow from the
 * waist that brings the head down to it. The ladle lies across the kettle.
 */
function serving(rig: Rig, t: number, {tool}: Mover): void {
  const lift = pulse(t, 0.04, 0.2, 0.84, 0.96);
  const out = pulse(t, 0.24, 0.42, 0.72, 0.86);
  const flat = rig.quaternion('hand_l');
  seiza(rig);
  bow(rig, 4 + 60 * out, 16 * out);
  const bowl = BOWL.clone()
    .lerp(vec(0, 0.7, 0.34), lift)
    .lerp(vec(0, 0.42, 0.62), out);
  handTo(rig, 'l', bowl.clone().add(vec(0.05, 0, 0)));
  level(rig, 'l', flat);
  // The right hand under its other side.
  handTo(
    rig,
    'r',
    bowl.clone().add(vec(-0.09, 0.0, 0)),
    1,
    vec(-1, -0.4, -0.3),
  );
  if (!tool) return;
  const kettle = spot(QUIET_SPOTS.kettle);
  // Across the kettle's mouth, its handle towards him.
  putTool(
    rig,
    tool,
    headAt(
      rig,
      tool,
      kettle.clone().add(vec(0.05, 0.03, 0.04)),
      [0.5, 0, 1],
      [0, 1, 0],
    ),
  );
}

/**
 * Standing bent at the stone basin: a ladle of water is drawn, poured into
 * the bowl, and the bowl swilled and emptied on the ground.
 */
function rinsing(rig: Rig, t: number, {tool}: Mover): void {
  const reach = pulse(t, 0.02, 0.18, 0.3, 0.44);
  const dip = pulse(t, 0.14, 0.22, 0.26, 0.34);
  const pour = pulse(t, 0.44, 0.54, 0.62, 0.7);
  const over = pulse(t, 0.36, 0.46, 0.64, 0.74);
  const swill = pulse(t, 0.7, 0.76, 0.84, 0.9);
  const empty = pulse(t, 0.84, 0.9, 0.94, 1);
  const flat = rig.quaternion('hand_l');
  stance(rig, {
    hips: [0, -0.05 - 0.17 * reach, 0.06 * reach],
    l: [0.07, 0.16],
    r: [-0.07, -0.1],
    toes: [8, -14],
  });
  bow(rig, 14 + 34 * reach + 10 * over, 12 * reach);
  rig.turn('spine_02', 'y', 12 * over + 22 * empty);
  const round = swill * TAU * 2 * ramp(t, 0.7, 0.9);
  const bowl = vec(
    0.2 + 0.03 * swill * Math.cos(round) + 0.22 * empty,
    0.86 - 0.12 * empty,
    0.36 + 0.03 * swill * Math.sin(round),
  );
  handTo(rig, 'l', bowl);
  level(rig, 'l', flat);
  // Tipped away to the side, onto the ground.
  rig.turn('hand_l', 'z', -80 * empty);
  if (!tool) return;
  const water = spot(QUIET_SPOTS.basin);
  const rest = headAt(
    rig,
    tool,
    vec(-0.3, 0.7, 0.4),
    [0.1, -0.3, 1],
    [0, 1, 0],
  );
  const down = headAt(
    rig,
    tool,
    water.clone().add(vec(0, 0.2 - 0.24 * dip, 0)),
    [0.15, -0.6, 1],
    [0, 1, 0],
  );
  const above = rig.where('hand_l').add(vec(-0.02, 0.2, 0.02));
  const full = headAt(rig, tool, above, [1, -0.25, 0.5], [0, 1, 0]);
  const tipped = headAt(rig, tool, above, [1, -0.25, 0.5], [0.4, 0.5, -0.8]);
  let where = between(rest, down, reach);
  where = between(where, between(full, tipped, pour), over);
  wield(rig, tool, where, false);
}

// The scribe.

/** Turns a hand, which the design has turned `was`, so that what it holds
 * points `to` and not `from`, as the design has it. */
function aimed(
  rig: Rig,
  side: 'l' | 'r',
  was: THREE.Quaternion,
  from: THREE.Vector3,
  to: THREE.Vector3,
): void {
  const turn = new THREE.Quaternion().setFromUnitVectors(
    from.clone().normalize(),
    to.clone().normalize(),
  );
  rig.face(`hand_${side}`, turn.multiply(was));
}

/** The brush with its tip at `tip`, held nearly upright as a brush is. */
function brushAt(rig: Rig, tool: HeldTool, tip: THREE.Vector3): void {
  wield(rig, tool, headAt(rig, tool, tip, [0.12, -1, 0.3], [0, 0, 1]), false);
}

/**
 * Kneeling at the low table, bent over the map: the brush is wetted on the
 * ink stone and drawn across the paper in three strokes, the left hand
 * holding the record flat beside it.
 */
function writing(rig: Rig, t: number, {tool}: Mover): void {
  const ink = pulse(t, 0.02, 0.1, 0.16, 0.24);
  const dab = pulse(t, 0.08, 0.12, 0.14, 0.18);
  // Three strokes, the brush lifted between them.
  const stroke = Math.min(2.999, ramp(t, 0.26, 0.9) * 3);
  const nth = Math.floor(stroke);
  const along = stroke - nth;
  const lifted = 1 - Math.min(1, Math.sin(along * Math.PI) / 0.35);
  const back = pulse(t, 0.9, 0.95, 0.97, 1);
  const flat = rig.quaternion('hand_l');
  const table = spot(QUIET_SPOTS.table);
  seiza(rig);
  bow(rig, 40 - 14 * back - 6 * ink, 12);
  rig.turn('spine_02', 'y', -10 * ink + 6 * (along - 0.5) * (1 - ink));
  rig.turn('head', 'y', -14 * ink);
  // The record lies on the table under the left hand.
  handTo(rig, 'l', table.clone().add(vec(0.26, 0.05, 0.14)));
  level(rig, 'l', flat);
  // Flat on the table: the design holds it tipped to be read.
  rig.turn('hand_l', 'x', -30);
  if (!tool) return;
  const line = table
    .clone()
    .add(vec(0.1 - 0.3 * along, 0.01 + 0.035 * lifted, 0.12 + 0.09 * nth));
  // Back to where the first stroke begins, as he sits up to look.
  line.lerp(table.clone().add(vec(0.1, 0.045, 0.12)), ramp(t, 0.9, 1));
  const stone = spot(QUIET_SPOTS.ink).add(vec(0, 0.07 - 0.07 * dab, 0));
  brushAt(rig, tool, line.lerp(stone, ink));
}

/**
 * Sitting back on the heels with the record lifted before the face in both
 * hands, the head going along its lines, and a nod at the end.
 */
function reading(rig: Rig, t: number, {tool}: Mover): void {
  const nod = pulse(t, 0.82, 0.88, 0.92, 0.98);
  const flat = rig.quaternion('hand_l');
  seiza(rig);
  bow(rig, 6 + 8 * nod);
  rig.turn('neck_01', 'x', 10 + 10 * nod);
  rig.turn('head', 'y', 12 * Math.sin(t * TAU * 3) * (1 - nod));
  handTo(rig, 'l', vec(0.14, 0.78, 0.36));
  level(rig, 'l', flat);
  // Tipped up towards the eyes.
  rig.turn('hand_l', 'x', -38);
  if (!tool) return;
  // The brush held clear of the paper, point up.
  wield(
    rig,
    tool,
    headAt(rig, tool, vec(-0.2, 0.86, 0.3), [-0.2, 1, 0.2], [0, 0, 1]),
    false,
  );
}

/**
 * Standing over the boundary stakes: a look down at them, counting with the
 * brush, and the count written on the record held in the left hand.
 */
function tallying(rig: Rig, t: number, {tool}: Mover): void {
  const count = pulse(t, 0.02, 0.12, 0.4, 0.5);
  const beat = Math.max(0, Math.sin(ramp(t, 0.1, 0.42) * TAU * 3));
  const note = pulse(t, 0.5, 0.6, 0.9, 0.98);
  const flat = rig.quaternion('hand_l');
  stance(rig, {
    hips: [0.02 * count, -0.05 - 0.05 * count, 0.03 * count],
    l: [0.05, 0.08],
    r: [-0.05, -0.06],
    toes: [10, -12],
  });
  bow(rig, 8 + 22 * count, -8 * count);
  rig.turn('spine_02', 'y', -12 * count + 8 * note);
  rig.turn('neck_01', 'x', 16 * note);
  handTo(rig, 'l', vec(0.12, 1.08, 0.34));
  level(rig, 'l', flat);
  rig.turn('hand_l', 'x', -24);
  if (!tool) return;
  // Pointed down at one stake after another.
  const pointing = placement(
    tool,
    vec(-0.26, 0.92 - 0.05 * beat, 0.42 + 0.03 * beat),
    [0.1, -0.75, 0.65],
    [0, 0, 1],
  );
  const paper = rig.where('hand_l').add(vec(-0.1, 0.07, 0.04));
  const lines = paper.add(
    vec(0.02 * Math.sin(t * TAU * 6), 0, 0.02 * Math.sin(t * TAU * 12)),
  );
  const noting = headAt(rig, tool, lines, [0.12, -1, 0.3], [0, 0, 1]);
  wield(rig, tool, between(pointing, noting, note), false);
}

// The priest.

/** The wand as the design holds it: up, and a little forward. */
const WAND = vec(0, 0.5, 0.08);

/**
 * The wand of paper streamers swung in wide, slow strokes over whoever
 * comes: up to the left and down across to the right, back the other way,
 * and once more, the whole body turning under it. Both hands are on it.
 */
function purifying(rig: Rig, t: number): void {
  const was = rig.quaternion('hand_r');
  const up = pulse(t, 0.02, 0.14, 0.86, 0.98);
  // -1 at the left, 1 at the right: left, right, left.
  const side = -Math.cos(ramp(t, 0.12, 0.88) * Math.PI * 3);
  // High at each end and low as it crosses the middle.
  const high = side * side;
  stance(rig, {
    hips: [-0.05 * side * up, -0.04 - 0.05 * (1 - high) * up, 0.02],
    l: [0.1, 0.03],
    r: [-0.1, -0.03],
    toes: [14, -14],
  });
  bow(rig, 6 + 16 * (1 - high) * up, 6);
  rig.turn('spine_02', 'y', -24 * side * up);
  rig.turn('spine_02', 'z', 8 * side * up);
  rig.turn('head', 'y', -12 * side * up);
  const hand = vec(-0.44 * side, 1.12 + 0.52 * high, 0.34 + 0.16 * (1 - high));
  handTo(rig, 'r', vec(-0.16, 1.08, 0.34).lerp(hand, up));
  // Up and out at each end, and forward as it comes down across.
  const wand = vec(0, 1, 0.25)
    .lerp(vec(-0.9 * side, 0.3 + 0.7 * high, 1 - 0.8 * high), up)
    .normalize();
  aimed(rig, 'r', was, WAND, wand);
  // The left hand below the right, on the handle.
  const base = rig.where('hand_r').addScaledVector(wand, -0.12);
  handTo(rig, 'l', base, 1, vec(1, -0.5, -0.2));
}

/**
 * Before the shrine: the wand held upright against the chest in both hands,
 * and two bows from the hips, deep and held.
 */
function worshipping(rig: Rig, t: number): void {
  const was = rig.quaternion('hand_r');
  const down =
    pulse(t, 0.16, 0.28, 0.38, 0.48) + pulse(t, 0.64, 0.76, 0.86, 0.96);
  // The wand lifted over the head before each bow, so that it shows from
  // behind too.
  const up = pulse(t, 0.02, 0.1, 0.16, 0.26) + pulse(t, 0.5, 0.58, 0.64, 0.74);
  stance(rig, {
    hips: [0, -0.03 * down, -0.12 * down],
    l: [0.04, 0],
    r: [-0.04, 0],
    toes: [8, -8],
  });
  bow(rig, 4 + 74 * down - 6 * up, 0);
  rig.turn('neck_01', 'x', 10 * down);
  const chest = rig.where('spine_03');
  const forward = vec(0, -0.5 * down, 1).normalize();
  const hold = chest
    .clone()
    .addScaledVector(forward, 0.26)
    .add(vec(-0.03, -0.06 + 0.5 * up, 0));
  handTo(rig, 'r', hold, 1, vec(-1, -0.5, -0.2));
  // Upright to the back, so that it bows with him.
  aimed(rig, 'r', was, WAND, vec(0, 1 - 0.75 * down, 0.2 + 0.9 * down));
  handTo(
    rig,
    'l',
    hold.clone().add(vec(0.07, -0.07, 0)),
    1,
    vec(1, -0.5, -0.2),
  );
}

// The monk.

/**
 * Sweeping: the broom slants across before him, from his right hand at his
 * chest down past his left at his waist to the bristles out at his left, and
 * is drawn over the ground in a wide arc as he turns with it; then lifted and
 * carried back.
 */
function sweeping(rig: Rig, t: number, {tool}: Mover): void {
  // 0 at the start of the stroke, 1 at its end, furthest to his left.
  const across = ramp(t, 0.08, 0.62) * (1 - ramp(t, 0.7, 1));
  const lifted = pulse(t, 0.62, 0.72, 0.9, 1);
  stance(rig, {
    hips: [mix(-0.07, 0.07, across), -0.1, 0.02],
    yaw: mix(-16, 12, across),
    l: [0.12, 0.14],
    r: [-0.12, -0.12],
    toes: [16, -20],
  });
  bow(rig, 32, 12);
  rig.turn('spine_02', 'y', mix(-20, 22, across));
  if (!tool) return;
  // Where the bristles are, round an arc before the feet.
  const angle = mix(-0.75, 0.85, across);
  const head = vec(
    0.4 + 0.7 * Math.sin(angle),
    0.03 + 0.14 * lifted,
    0.35 + 0.5 * Math.cos(angle),
  );
  // The right hand before the right of his chest, well under his chin, so
  // that the top of the handle goes up past his shoulder and not his face.
  const grip = fromChest(
    rig,
    // Carried back at his right.
    mix(-0.2, -0.12, across) - 0.16 * lifted,
    -0.26,
    0.26,
  );
  const where = aboveGround(
    rig,
    tool,
    headFrom(rig, tool, grip, head, [0, 0, 1]),
  );
  // The broom is longer than that: his hands are down its handle, and go
  // along it as the bristles come nearer and further.
  wield(rig, tool, where, true, chokedTo(tool, where, grip));
}

/**
 * Kneeling in prayer, the broom laid down beside him: the palms together
 * before the chest, the body rocking as he chants, and a bow that takes the
 * hands and the forehead to the ground.
 */
function praying(rig: Rig, t: number, {tool}: Mover): void {
  const down = pulse(t, 0.5, 0.66, 0.8, 0.94);
  const chant = Math.sin(t * TAU * 4) * (1 - down);
  seiza(rig);
  bow(rig, 10 + 5 * chant + 62 * down, -12 * down);
  rig.turn('neck_01', 'x', 12 * (1 - down));
  const chest = rig.where('spine_03');
  for (const side of SIDES) {
    const out = side === 'l' ? 1 : -1;
    const palms = chest.clone().add(vec(0.035 * out, -0.02, 0.24));
    const ground = vec(0.16 * out, 0.06, 0.58);
    handTo(rig, side, palms.lerp(ground, down), 1, vec(out, -0.7, -0.1));
  }
  if (!tool) return;
  // On the ground behind his feet, across.
  putTool(
    rig,
    tool,
    aboveGround(
      rig,
      tool,
      placement(tool, vec(-0.65, 0.04, -0.55), [1, 0.17, 0.05], [0, 0, 1]),
    ),
  );
}

export function workingQuiet(rig: Rig, t: number, mover: Mover): void {
  switch (mover.work as QuietStyle) {
    case 'brew':
      return brewing(rig, t, mover);
    case 'serve':
      return serving(rig, t, mover);
    case 'rinse':
      return rinsing(rig, t, mover);
    case 'write':
      return writing(rig, t, mover);
    case 'read':
      return reading(rig, t, mover);
    case 'reckon':
      return tallying(rig, t, mover);
    case 'purify':
      return purifying(rig, t);
    case 'worship':
      return worshipping(rig, t);
    case 'sweep':
      return sweeping(rig, t, mover);
    case 'pray':
      return praying(rig, t, mover);
  }
}
