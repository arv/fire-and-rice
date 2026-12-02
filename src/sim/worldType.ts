/**
 * The whole world's schema: the core records (world.ts) and every system's
 * slices. save.ts, clone.ts and hash.ts are each a few lines over this, so
 * there is one place a field is registered and no way to keep it in one of
 * the three and not another.
 */
import {Hasher, SchemaError, type Type} from './schema.ts';
import {SYSTEMS} from './systems/index.ts';
import type {Slice, System} from './systems/system.ts';
import {WORLD_CORE, type World} from './world.ts';

/** Every slice, by name: an order that does not depend on the tick's. */
export function slicesOf(systems: readonly System[]): Slice<unknown>[] {
  const out = systems
    .flatMap(s => s.slices ?? [])
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  out.forEach((slice, i) => {
    if (out[i - 1]?.name === slice.name) {
      throw new Error(`two slices are named ${slice.name}`);
    }
  });
  return out;
}

export function worldType(
  slices: readonly Slice<unknown>[] = slicesOf(SYSTEMS),
): Type<World> {
  const read = (world: World, slice: Slice<unknown>): unknown => {
    const value = world.slices.get(slice.name);
    if (value === undefined) {
      throw new SchemaError(`the world has no slice ${slice.name}`);
    }
    return value;
  };
  const assemble = (
    core: ReturnType<typeof WORLD_CORE.clone>,
    each: (slice: Slice<unknown>) => unknown,
  ): World => ({
    ...core,
    slices: new Map(slices.map(s => [s.name, each(s)])),
    pendingDeltas: [],
    pendingEvents: [],
    cache: new Map(),
    mapRevision: 0,
  });
  return {
    // A slice added later stays out, so that the saves from before it still
    // match; one whose own shape has changed fails to decode.
    sig: `${WORLD_CORE.sig};${slices
      .filter(s => !s.addedLater)
      .map(s => `${s.name}:${s.type.sig}`)
      .join(';')}`,
    clone: world =>
      assemble(WORLD_CORE.clone(world), s => s.type.clone(read(world, s))),
    hash(h, world) {
      WORLD_CORE.hash(h, world);
      for (const slice of slices) {
        h.text(slice.name);
        slice.type.hash(h, read(world, slice));
      }
    },
    encode: world => ({
      ...(WORLD_CORE.encode(world) as object),
      slices: Object.fromEntries(
        slices.map(s => [s.name, s.type.encode(read(world, s))]),
      ),
    }),
    decode(raw) {
      const core = WORLD_CORE.decode(raw);
      const stored = (raw as {slices?: Record<string, unknown>}).slices ?? {};
      return assemble(core, s =>
        s.addedLater && stored[s.name] === undefined
          ? s.init()
          : s.type.decode(stored[s.name]),
      );
    },
  };
}

/** A short word for this build's world shape. */
export function schemaId(type: Type<World>): string {
  const h = new Hasher();
  h.text(type.sig);
  return h.digest().toString(16).padStart(8, '0');
}
