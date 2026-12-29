/**
 * The blows that throw something off, by the way of working: the moments of
 * the clip each lands, where, and what flies. The moments and the spots are
 * the clips' own, so that a chip leaves the trunk as the axe is seen to bite.
 */
import {FIRE_WORK} from '../../../tools/art/recipes/fireWork.ts';
import type {WorkStyle} from './clips.ts';
import type {Spray} from './effects.ts';
import {HAMMER_LANDS, HAMMER_SPOT} from './workClips.ts';
import {POUND, STRIKES, TAPS} from './workClipsFire.ts';
import {LANDS, WORK_SPOT} from './workClipsLand.ts';

export interface Blows {
  /** Shares of the way through the cycle. */
  lands: readonly number[];
  /** In metres from between the feet: to the left, up and ahead. */
  at: readonly [number, number, number];
  throws: Spray;
}

const BLOWS: Partial<Record<WorkStyle, Blows>> = {
  chop: {lands: [LANDS.chop], at: WORK_SPOT.chop, throws: 'wood'},
  pick: {lands: [LANDS.pick], at: WORK_SPOT.pick, throws: 'stone'},
  dig: {lands: [LANDS.dig], at: WORK_SPOT.dig, throws: 'sand'},
  plant: {lands: [LANDS.plant], at: WORK_SPOT.plant, throws: 'earth'},
  hammer: {lands: [HAMMER_LANDS], at: HAMMER_SPOT, throws: 'sawdust'},
  forgeStrike: {
    lands: STRIKES.map(([, , land]) => land),
    at: FIRE_WORK.anvil,
    throws: 'anvil',
  },
  bladeDraw: {
    lands: TAPS.map(([, , land]) => land),
    at: FIRE_WORK.bladeAnvil,
    throws: 'blade',
  },
  powderPound: {lands: [POUND[2]], at: FIRE_WORK.mortar, throws: 'powder'},
};

export function blowsOf(style: WorkStyle | undefined): Blows | undefined {
  return style && BLOWS[style];
}

/** Whether a clip going from one phase to another, in cycles, passes this
 * moment of its cycle on the way. */
export function passes(from: number, to: number, moment: number): boolean {
  return Math.floor(to - moment) > Math.floor(from - moment);
}
