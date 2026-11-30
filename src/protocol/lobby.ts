/**
 * The lobby's match settings: the wire contract between the waiting room and
 * the relay. The host tunes them, every seat watches, and the server builds
 * the world from its own sanitized copy. Nothing here is trusted off the
 * wire: sanitizeLobbyConfig is the one gate.
 */
import {MAX_MAP_SIZE, MIN_MAP_SIZE} from '../shared/grid.ts';

export interface LobbyConfig {
  /** Computer seats to fill at match start. A joining human takes a chair
   * ahead of a computer. */
  ai: number;
  /** Worldgen seed. */
  seed: number;
  /** Playable side in tiles. Absent unless the host names one: the world
   * is then sized by how many sit down (sim/defs/mapGen.ts). */
  size?: number;
  /** 'easy', 'normal' or 'hard' for the computer seats; a word the sim does
   * not know is normal. */
  difficulty: string;
}

/** Seats at the table, people and computers together. */
export const MAX_SEATS = 4;

export const DEFAULT_SEED = 17;

export function defaultLobbyConfig(): LobbyConfig {
  return {
    ai: 0,
    seed: DEFAULT_SEED,
    difficulty: 'normal',
  };
}

/** Lay an untrusted patch over a good config: unknown and wrong-typed fields
 * are ignored and numbers clamped. */
export function sanitizeLobbyConfig(
  base: LobbyConfig,
  patch: unknown,
): LobbyConfig {
  const out = {...base};
  if (typeof patch !== 'object' || patch === null) return out;
  const p = patch as Record<string, unknown>;
  if (typeof p.ai === 'number' && Number.isFinite(p.ai)) {
    out.ai = Math.max(0, Math.min(MAX_SEATS - 1, Math.floor(p.ai)));
  }
  if (typeof p.seed === 'number' && Number.isFinite(p.seed)) {
    out.seed = p.seed | 0;
  }
  if (typeof p.size === 'number' && Number.isFinite(p.size)) {
    // Even, as the world builder will make it.
    out.size =
      Math.max(MIN_MAP_SIZE, Math.min(MAX_MAP_SIZE, Math.floor(p.size))) & ~1;
  }
  if (typeof p.difficulty === 'string' && p.difficulty.length <= 24) {
    out.difficulty = p.difficulty;
  }
  return out;
}
