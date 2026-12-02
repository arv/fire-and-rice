/**
 * What a system is: some private state, a step of the tick, and the
 * commands it answers. A system lives in its own file and exports a
 * function returning one of these; systems/index.ts fixes the order.
 *
 * A system holds no state of its own. The factory runs once per process and
 * every world shares what it returns (the server runs many), so a variable
 * it closes over, or one at module level, leaks between matches and is lost
 * on save. State goes in a slice; what can be rebuilt goes in derived()
 * (world.ts).
 */
import type {Rng} from '../../shared/rng.ts';
import type {CommandOf} from '../commands.ts';
import type {CommandKind, Owner} from '../ids/types.ts';
import type {Type} from '../schema.ts';
import type {Building, Unit, World} from '../world.ts';

/**
 * A named piece of a system's state, held in `world.slices`. Declaring it
 * here is the registration: save, clone and hash pick it up from the
 * system's `slices` list and nothing else needs to change.
 */
export interface Slice<T> {
  /** Unique across systems; part of the save. */
  readonly name: string;
  readonly type: Type<T>;
  init(): T;
  /** Added after saves were in players' hands: a save without it loads, with
   * `init`, and it is left out of the schema id that refuses other shapes. */
  readonly addedLater: boolean;
}

export function defineSlice<T>(
  name: string,
  type: Type<T>,
  init: () => T,
  {addedLater = false}: {addedLater?: boolean} = {},
): Slice<T> {
  return {name, type, init, addedLater};
}

/** The slice's value in this world. Mutate it in place, or setSlice. */
export function getSlice<T>(world: World, slice: Slice<T>): T {
  const value = world.slices.get(slice.name);
  if (value === undefined) {
    throw new Error(`slice ${slice.name} is not registered by any system`);
  }
  return value as T;
}

export function setSlice<T>(world: World, slice: Slice<T>, value: T): void {
  getSlice(world, slice);
  world.slices.set(slice.name, value);
}

/** One handler per command kind. A kind no system claims does nothing. */
export type CommandHandlers = {
  [K in CommandKind]?: (
    world: World,
    playerId: Owner,
    cmd: CommandOf<K>,
    rng: Rng,
  ) => void;
};

export interface System {
  name: string;
  slices?: readonly Slice<unknown>[];
  commands?: CommandHandlers;
  /** One step of every tick, in the order of systems/index.ts. */
  tick?(world: World, rng: Rng): void;
  /** A body or a destroyed building is about to leave the world: drop
   * whatever still points at it. */
  unitRemoved?(world: World, unit: Unit): void;
  buildingRemoved?(world: World, building: Building): void;
}
