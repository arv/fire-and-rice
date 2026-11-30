/** Rain days and typhoons. Task 2A. */
import type {System} from './system.ts';

/** The weather every seat sees. */
export interface Weather {
  /** A rain day: musket volleys mostly miss (task 2D). */
  rain: boolean;
  /** The typhoon announced or raging, or null. It arrives at `atTick`. */
  typhoon: {x: number; y: number; radius: number; atTick: number} | null;
}

export function weatherSystem(): System {
  return {name: 'weather'};
}
