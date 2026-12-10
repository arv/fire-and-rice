import type {UnitRecipe} from '../../../tools/art/recipes/unitTypes.ts';
import type {PosedClip} from '../walker/bakeBones.ts';
import {bowIdle, shoot, SHOOT_SECONDS} from './archerClips.ts';
import {
  HELD_FPS,
  HOIST_SECONDS,
  cradling,
  hoisting,
  shareAt,
  STOOP_SECONDS,
  stooping,
  type CarryLook,
} from './carryClips.ts';
/**
 * The clips every kind of person plays: walking, carrying, standing, each
 * trade's work, the soldiers' fighting, and falling. All made in code
 * (rig.ts), from each design's own pose.
 */
import {climbing} from './climbClips.ts';
import {GAITS, LONG_GAITS, longName, striding, type Gait} from './gait.ts';
import {aimLimb, handTo, mix, pulse, stance, vec} from './poseHelpers.ts';
import type {Rig} from './rig.ts';
import {
  beat,
  braced,
  buttStroke,
  CLUB_SECONDS,
  clubStrike,
  flinch,
  gunCarried,
  gunIdle,
  reload,
  RELOAD_SECONDS,
  rideDown,
  riderIdle,
  slash,
  SLASH_SECONDS,
  spearCarried,
  spearCharge,
  spearIdle,
  sweep,
  thrust,
  THRUST_SECONDS,
} from './soldierClips.ts';
import {
  aboveGround,
  between,
  carryAboveGround,
  placement,
  placementNow,
  putTool,
  type HeldTool,
} from './toolSwing.ts';
import {working, workSeconds} from './workClips.ts';
import {
  FARMER_WORKS,
  FISHER_WORKS,
  HARBOUR_WORKS,
  TEA_WORKS,
  type FieldsStyle,
} from './workClipsFields.ts';
import type {FireStyle} from './workClipsFire.ts';
import type {QuietStyle} from './workClipsQuiet.ts';
import type {TradeWork} from './workClipsTrade.ts';

export type ClipName =
  | 'walk'
  | 'run'
  | 'haul'
  | 'haulRun'
  | 'stoop'
  | 'hoist'
  | 'cradle'
  | 'cradleHoist'
  | 'cradleIdle'
  | 'idle'
  | 'work'
  | 'work2'
  | 'work3'
  | 'work4'
  | 'fight'
  | 'fight2'
  | 'hit'
  | 'brace'
  | 'charge'
  | 'reload'
  | 'climb'
  | 'death';

/** How a trade moves while it works. */
export type WorkStyle =
  | 'chop'
  | 'pick'
  | 'dig'
  | 'hammer'
  | 'pound'
  | 'tend'
  | 'plant'
  | 'trade'
  | FieldsStyle
  | FireStyle
  | TradeWork
  | QuietStyle;

/** The roles that have clips of their own. */
export type Role = 'civilian' | 'ashigaru' | 'musketeer' | 'rider' | 'archer';

export interface Mover {
  role: Role;
  work: WorkStyle;
  /** Every way it works, the first of them `work`. */
  works: readonly WorkStyle[];
  /** How far each arm swings as it walks, 0..1: none for an arm that holds
   * something steady. */
  swing: {l: number; r: number};
  /** A tool or weapon in the right hand, which clips may move. */
  tool?: HeldTool | undefined;
  /** Where it carries a load; on the back if not said. */
  carries?: CarryLook;
  /** It also brings loads a few steps in its arms (render/carryOut.ts),
   * and has the clips for that. */
  cradles?: boolean;
}

/** How far each arm may swing: not one that holds or steadies something. */
export function swingOf(recipe: UnitRecipe): Mover['swing'] {
  const free = (side: 'l' | 'r'): number => {
    const hand = `hand_${side}` as const;
    const grip = recipe.hands?.[hand];
    if (grip && grip !== 'open') return 0;
    return recipe.items.some(item => item.on === hand) ? 0 : 1;
  };
  return {l: free('l'), r: free('r')};
}

/** The clip of the `n`th of a trade's ways of working, from 0. */
export function workClip(n: number): ClipName {
  return (['work', 'work2', 'work3', 'work4'] as const)[n] ?? 'work';
}

/** Every way a trade works, up to four. The places of its building's round
 * say which is done where, by its number here (`WorkPlace.work` in
 * tools/art/recipes/types.ts). */
export function workStyles(key: string): readonly WorkStyle[] {
  switch (key) {
    case 'farmer':
      return FARMER_WORKS;
    case 'teaFarmer':
      return TEA_WORKS;
    case 'fisher':
      return FISHER_WORKS;
    case 'harbourMaster':
      return HARBOUR_WORKS;
    case 'charcoalBurner':
      return ['kilnRake', 'kilnFeed'];
    case 'smelter':
      return ['furnaceCharge', 'bellowsTread'];
    case 'smith':
      return ['forgeStrike', 'forgeHeat', 'forgeQuench'];
    case 'swordsmith':
      return ['bladeDraw', 'bladePolish', 'bladeSight'];
    case 'miller':
      return ['powderPound', 'powderSieve'];
    case 'brewer':
      return ['stir', 'mash'];
    case 'groom':
      return ['rake', 'hay'];
    case 'merchant':
      return ['weigh', 'show'];
    case 'teaMaster':
      return ['rinse', 'brew', 'serve'];
    case 'scribe':
      return ['reckon', 'write', 'read'];
    case 'priest':
      return ['purify', 'worship'];
    case 'monk':
      return ['sweep', 'pray'];
    default:
      return [workStyle(key)];
  }
}

/** The trade's main way of working, by the design's key. */
export function workStyle(key: string): WorkStyle {
  switch (key) {
    case 'woodcutter':
      return 'chop';
    case 'quarryWorker':
      return 'pick';
    case 'digger':
      return 'dig';
    case 'builder':
    case 'smith':
    case 'swordsmith':
      return 'hammer';
    case 'farmer':
      return 'reap';
    case 'teaFarmer':
      return 'pluck';
    case 'miller':
      return 'pound';
    case 'fisher':
      return 'cast';
    case 'forester':
      return 'plant';
    case 'merchant':
      return 'trade';
    case 'harbourMaster':
      return 'tally';
    case 'teaMaster':
    case 'scribe':
    case 'priest':
    case 'monk':
      return workStyles(key)[0]!;
    default:
      return 'tend';
  }
}

const TAU = Math.PI * 2;

/** Frames a cycle of a gait is baked at. */
const GAIT_FPS = 60;

/** Standing: breathing, a slow look round, and the weight going over from
 * one foot to the other, the hip of the slack leg dropping. */
function breathing(rig: Rig, t: number): void {
  const a = t * TAU;
  const over = Math.sin(a);
  stance(rig, {
    hips: [0.035 * over, -0.02 - 0.006 * Math.abs(over), 0],
    roll: 3.5 * over,
    l: [0.03, 0.05],
    r: [-0.03, -0.03],
    toes: [10, -14],
  });
  rig.turn('spine_01', 'z', -5 * over);
  rig.turn('spine_03', 'x', 1.8 * Math.sin(a * 2));
  rig.turn('head', 'y', 18 * Math.sin(a));
}

/** Where the dead let go of what they held: flat on the ground beside where
 * they come to lie, its working end the way they fell. */
function dropTool(rig: Rig, {tool, role}: Mover, s: number): void {
  if (!tool) return;
  const rider = role === 'rider';
  const lying = placement(
    tool,
    rider ? vec(-1.45, 0.05, 0.45) : vec(-0.52, 0.05, -0.25),
    rider ? [-0.8, 0, 0.6] : [-0.14, 0, -1],
    [1, 0, 0],
  );
  const held = placementNow(rig, tool);
  // It leaves the hand once the fall is under way, and is down before the
  // body is.
  const gone = Math.min(1, Math.max(0, (s - 0.12) / 0.66));
  putTool(rig, tool, aboveGround(rig, tool, between(held, lying, gone * gone)));
}

/** Falls over backwards, or off the side of a horse, and lies flat: `t` is
 * how far down. */
function falling(rig: Rig, t: number, mover: Mover): void {
  const s = Math.min(1, t * 1.15) ** 2;
  const rider = mover.role === 'rider';
  if (rider) {
    // The legs come out of the stirrups and straighten as he goes over, so
    // that neither is left in the ground.
    for (const [side, out] of [
      ['l', 0.1],
      ['r', -0.22],
    ] as const) {
      const down = vec(out, -1, 0);
      aimLimb(rig, `thigh_${side}`, `calf_${side}`, down, s);
      aimLimb(rig, `calf_${side}`, `foot_${side}`, down, s);
    }
    // Sideways first, then down: clear of the saddle before he drops.
    const over = Math.min(1, t * 1.15);
    rig.turn('pelvis', 'z', 90 * s);
    const hips = rig.where('pelvis');
    rig.shift(-1.15 * over, (0.2 - hips.y) * s, 0);
  } else {
    // The knees go first, the feet where they stood, and he goes over
    // backwards from there rather than stiff from the ankles.
    const buckle = pulse(t, 0, 0.3, 0.5, 0.85);
    stance(rig, {
      hips: [0, -0.26 * buckle, -0.1 * buckle],
      l: [0, 0],
      r: [0, 0],
    });
    rig.turn('spine_01', 'x', 14 * buckle);
    rig.turn('pelvis', 'x', -90 * s);
    const hips = rig.where('pelvis');
    rig.shift(0, (0.19 - hips.y) * s, -0.35 * s);
    for (const side of ['l', 'r'] as const) {
      const out = side === 'l' ? 0.08 : -0.1;
      // Out straight along the ground, one knee a little up.
      aimLimb(rig, `thigh_${side}`, `calf_${side}`, vec(out, -0.04, 1), s);
      aimLimb(
        rig,
        `calf_${side}`,
        `foot_${side}`,
        vec(out, side === 'l' ? -0.12 : -0.06, 1),
        s,
      );
    }
  }
  rig.turn('head', 'y', 30 * s);
  // Both arms end on the ground, flung out.
  for (const [side, sign] of [
    ['l', 1],
    ['r', -1],
  ] as const) {
    const shoulder = rig.where(`upperarm_${side}`);
    const flung = rider
      ? vec(shoulder.x + 0.18, 0.08, sign * 0.52)
      : vec(sign * 0.55, 0.08, mix(shoulder.z, shoulder.z + 0.34, s));
    handTo(rig, side, flung, s, vec(sign, -0.2, -0.4));
  }
  dropTool(rig, mover, Math.min(1, t * 1.15));
}

/** A rider on the move; the horse's own motion carries it. */
function riding(rig: Rig, t: number): void {
  const a = t * TAU;
  rig.turn('spine_01', 'x', 12 + 5 * Math.sin(a * 2));
  rig.turn('neck_01', 'x', -10 - 3 * Math.sin(a * 2 - 0.7));
  rig.turn('upperarm_r', 'x', 8 * Math.sin(a * 2 - 0.5));
}

/** The clips one design plays, over its rig. */
export function clipsFor(rig: Rig, mover: Mover): PosedClip[] {
  const clip = (
    name: ClipName | `${ClipName}+`,
    duration: number,
    pose: (t: number) => void,
    fps?: number,
  ): PosedClip => ({
    name,
    duration,
    ...(fps !== undefined && {fps}),
    pose: t => {
      rig.reset();
      pose(t);
    },
  });
  const {role} = mover;
  if (role === 'rider') {
    return [
      clip('walk', 1, t => riding(rig, t)),
      clip('idle', 3, t => riderIdle(rig, t, mover)),
      clip('fight', SLASH_SECONDS, t => slash(rig, t, mover)),
      clip('fight2', SLASH_SECONDS, t => sweep(rig, t, mover)),
      clip('hit', 1 / 30, () => flinch(rig, mover)),
      clip('charge', 1, t => rideDown(rig, t, mover)),
      clip('death', 1, t => falling(rig, t, mover)),
    ];
  }
  // A gun is let down from the aim the design has it at, both arms turning
  // together about the line through the shoulders, which keeps both hands on
  // it.
  const carried = (): void => {
    // The bow is let down from the design's full draw.
    if (role === 'archer') bowIdle(rig, 0);
    if (role !== 'musketeer') return;
    rig.turn('upperarm_l', 'x', 30);
    rig.turn('upperarm_r', 'x', 30);
  };
  // Each gait twice, at its shortest stride and its longest, blended in
  // step by pace (peopleLayer.ts). Played at up to two cycles a second, so
  // baked finer than the rest: the second of two rows the shader blends is
  // not smoothed between frames.
  const strides = (
    name: 'walk' | 'run' | 'haul' | 'haulRun' | 'charge' | 'cradle',
    over: (t: number) => void,
  ): PosedClip[] =>
    ([GAITS[name], LONG_GAITS[name]] as Gait[]).map((g, i) => {
      const pose = striding(rig, g, mover);
      return clip(
        i === 0 ? name : (longName(name) as `${ClipName}+`),
        1,
        t => {
          carried();
          pose(t);
          over(t);
        },
        GAIT_FPS,
      );
    });
  // A civilian's tool, which goes with the hand that has it: out of the
  // ground wherever that hand goes.
  const carrying = (): void => {
    if (role === 'civilian' && mover.tool) carryAboveGround(rig, mover.tool);
  };
  const gait = (name: 'walk' | 'run' | 'haul' | 'haulRun'): PosedClip[] =>
    strides(name, t => {
      if (role === 'ashigaru') spearCarried(rig, t, mover);
      if (role === 'musketeer') gunCarried(rig, t, mover);
      carrying();
    });
  const clips = [
    ...gait('walk'),
    ...gait('run'),
    clip('idle', 3, t => {
      if (role === 'ashigaru') spearIdle(rig, t, mover);
      else if (role === 'musketeer') gunIdle(rig, t, mover);
      else if (role === 'archer') {
        breathing(rig, t);
        bowIdle(rig, t);
      } else breathing(rig, t);
      carrying();
    }),
    clip('death', 1, t => {
      carried();
      falling(rig, t, mover);
    }),
    // Held still, and blended in for a moment by whoever is struck.
    clip('hit', 1 / 30, () => {
      carried();
      flinch(rig, mover);
    }),
  ];
  // Up a watchtower's ladder: anyone it lets in, who takes a bow up there.
  if (role !== 'archer') {
    clips.push(clip('climb', 1, t => climbing(rig, t, mover)));
  }
  if (role === 'civilian') {
    clips.push(
      ...gait('haul'),
      ...gait('haulRun'),
      clip(
        'stoop',
        STOOP_SECONDS,
        t => {
          stooping(rig, shareAt(t, STOOP_SECONDS), mover);
          carrying();
        },
        HELD_FPS,
      ),
      clip(
        'hoist',
        HOIST_SECONDS,
        t => {
          hoisting(rig, shareAt(t, HOIST_SECONDS), mover);
          carrying();
        },
        HELD_FPS,
      ),
      ...(mover.cradles ? cradleClips(rig, mover, clip, strides) : []),
      ...mover.works.map((work, n) =>
        clip(workClip(n), workSeconds(work), t =>
          working(rig, t, {...mover, work}),
        ),
      ),
    );
  } else if (role === 'ashigaru') {
    clips.push(
      // Two blows, either of which may follow the other: both start and end
      // on guard and land at the same moment.
      clip('fight', THRUST_SECONDS, t => thrust(rig, t, mover)),
      clip('fight2', THRUST_SECONDS, t => beat(rig, t, mover)),
      clip('brace', 2, t => braced(rig, t, mover)),
      ...strides('charge', t => spearCharge(rig, t, mover)),
    );
  } else if (role === 'archer') {
    clips.push(clip('fight', SHOOT_SECONDS, t => shoot(rig, t)));
  } else {
    clips.push(
      clip('fight', CLUB_SECONDS, t => clubStrike(rig, t, mover)),
      clip('fight2', CLUB_SECONDS, t => buttStroke(rig, t, mover)),
      clip('reload', RELOAD_SECONDS, t => reload(rig, t, mover)),
    );
  }
  return clips;
}

/** Walking, standing and taking a load up with it held in the arm. */
function cradleClips(
  rig: Rig,
  mover: Mover,
  clip: (
    name: ClipName,
    seconds: number,
    pose: (t: number) => void,
    fps?: number,
  ) => PosedClip,
  strides: (name: 'cradle', over: (t: number) => void) => PosedClip[],
): PosedClip[] {
  rig.reset();
  const stood = rig.quaternion('spine_03').clone();
  const arms: Mover = {...mover, carries: 'arms'};
  return [
    ...strides('cradle', () => cradling(rig, stood, mover.swing)),
    clip('cradleIdle', 3, t => {
      breathing(rig, t);
      cradling(rig, stood, mover.swing);
    }),
    clip(
      'cradleHoist',
      HOIST_SECONDS,
      t => hoisting(rig, shareAt(t, HOIST_SECONDS), arms),
      HELD_FPS,
    ),
  ];
}

/** The row to show for a clip that plays once and stays, `done` of the way
 * through: never on into the row that would loop it. */
export function heldPhase(done: number, frames: number): number {
  return Math.min(done, (frames - 1) / frames);
}
