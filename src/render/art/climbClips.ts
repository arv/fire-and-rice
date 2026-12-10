/**
 * Climbing a ladder, facing it: a hand and the other side's foot go up a
 * rung together while the other two hold, then the other pair. The body is
 * carried up as it is drawn (render/climbs.ts), so in the clip the rungs
 * held slide down past it and a limb let go reaches up again.
 */
import type {Mover} from './clips.ts';
import {ramp, vec, type Side} from './poseHelpers.ts';
import type {Rig} from './rig.ts';
import {aboveGround, placement, putTool} from './toolSwing.ts';

/** Metres a hand or foot goes up when it moves: two rungs of a pack ladder
 * scaled to the watchtower's (tools/art/designs/buildings/watchtower.ts). */
const STEP = 0.35;
/** Metres the body rises in one cycle of the clip: each pair moves once. */
export const CLIMB_RISE = 2 * STEP;
/** How far ahead of the body the rungs are at its feet, and how much
 * further ahead for each metre up: the watchtower's ladder leans in. */
const RUNGS = 0.18;
const LEAN = 0.25;

/** Of the cycle, when each limb sets off up: a hand with the other foot. */
const SETS_OFF = {hand_l: 0, foot_r: 0, hand_r: 0.5, foot_l: 0.5} as const;

/** How far above its lowest a limb is `t` of the way through the cycle, and
 * how far it is drawn back off the rungs to clear them as it goes. */
function hold(t: number, limb: keyof typeof SETS_OFF): [number, number] {
  const u = (((t + SETS_OFF[limb]) % 1) + 1) % 1;
  // Holding: the rung goes down past the body as it is carried up.
  if (u < 0.5) return [STEP * (1 - 2 * u), 0];
  const s = (u - 0.5) * 2;
  return [STEP * ramp(s, 0, 1), Math.sin(Math.PI * s)];
}

/** Where on the rungs a limb is, `up` metres above the feet. */
const onRung = (side: Side, wide: number, up: number, back: number) =>
  vec(side === 'l' ? wide : -wide, up, RUNGS + up * LEAN - back);

/** Degrees the body leans in to the ladder: from the hips, and more from
 * the back. */
const HIPS_IN = 10;
const BACK_IN = 12;

export function climbing(rig: Rig, t: number, {tool}: Mover): void {
  rig.turn('pelvis', 'x', HIPS_IN);
  for (const side of ['l', 'r'] as const) {
    const [up, clear] = hold(t, `foot_${side}`);
    rig.reach(
      `thigh_${side}`,
      `calf_${side}`,
      `foot_${side}`,
      onRung(side, 0.11, 0.08 + up, 0.06 + 0.12 * clear),
      vec(0, 0, 1),
    );
  }
  // Leaning in to the ladder, and looking up it.
  rig.turn('spine_01', 'x', BACK_IN);
  rig.turn('head', 'x', -10 - HIPS_IN - BACK_IN);
  for (const side of ['l', 'r'] as const) {
    const [up, clear] = hold(t, `hand_${side}`);
    rig.reach(
      `upperarm_${side}`,
      `lowerarm_${side}`,
      `hand_${side}`,
      onRung(side, 0.18, 1.6 + up, 0.12 * clear),
      vec(side === 'l' ? 1 : -1, -0.5, -0.5),
    );
  }
  // What it holds goes over its back, slant, to leave the hands free.
  if (tool) {
    const back = rig.where('spine_03').add(vec(0, -0.05, -0.2));
    const slung = placement(tool, back, [-0.8, 1, 0], [0, 0, -1]);
    putTool(rig, tool, aboveGround(rig, tool, slung));
  }
}
