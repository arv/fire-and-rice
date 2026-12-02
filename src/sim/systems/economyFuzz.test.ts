/**
 * Everything that can be undone, undone at random moments (lesson L3 of the
 * old game's fixes): sites part-paid, buildings upgrading, markets selling,
 * harbours with boats under way and staffed workplaces mid-cycle are
 * demolished, paused, resumed, reprioritised, garrisoned and had their sales
 * switched while goods are in flight. After EVERY tick the shared invariants
 * hold, goods are conserved by the ledger, no upgrade crew outlives its
 * building and no consignment sails to a building that is gone.
 *
 * Seeded and deterministic. VITE_SERF_FUZZ_TICKS=n runs it longer (and over more
 * seeds with VITE_SERF_FUZZ_SEEDS=n, from VITE_SERF_FUZZ_FIRST_SEED=n).
 */
import {describe, expect, it} from 'vitest';
import {tileIdx} from '../../shared/grid.ts';
import {Rng} from '../../shared/rng.ts';
import type {SimCommand} from '../commands.ts';
import {mischief, strait} from '../debug/busyWorld.ts';
import {checkInvariants} from '../debug/invariants.ts';
import {buildCommand} from '../debug/scenario.ts';
import {footprintOf, forEachFootprintTile} from '../footprint.ts';
import {hashWorld} from '../hash.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {tickWorld} from '../tick.ts';
import type {World} from '../world.ts';
import {builderOf, crewSlice, isUpgrading} from './constructionCrew.ts';
import {checkLedger, markLedger} from './logisticsLedger.ts';
import {consignments} from './shippingState.ts';
import {getSlice} from './system.ts';

const TICKS = Number(
  (import.meta.env.VITE_SERF_FUZZ_TICKS as string | undefined) ?? 6000,
);
const SEEDS = Number(
  (import.meta.env.VITE_SERF_FUZZ_SEEDS as string | undefined) ?? 4,
);
const FIRST_SEED = Number(
  (import.meta.env.VITE_SERF_FUZZ_FIRST_SEED as string | undefined) ?? 1,
);

/** What the mayhem actually reached, summed over seeds. */
const reached: Record<string, number> = {};
const reach = (what: string): void => {
  reached[what] = (reached[what] ?? 0) + 1;
};

/** What the shared checks know nothing about. */
function extraChecks(world: World): string[] {
  const out: string[] = [];
  for (const [id] of getSlice(world, crewSlice)) {
    const b = world.buildings.get(id);
    if (!b || (!b.dead && !isUpgrading(b))) out.push(`crew of nothing: ${id}`);
  }
  const claimed = new Map<number, number>();
  for (const b of world.buildings.values()) {
    if (b.dead) continue;
    const builder = isUpgrading(b) ? builderOf(world, b) : undefined;
    if (builder && builder.id === b.workerId) {
      out.push(`building ${b.id}: one person, two places`);
    }
    if (b.upgrade === 0 && b.state === 1 && Object.keys(b.needs).length > 0) {
      out.push(`building ${b.id}: needs goods for nothing`);
    }
    forEachFootprintTile(footprintOf(b), (x, y) => {
      const idx = tileIdx(x, y, world.map.size);
      const other = claimed.get(idx);
      if (other !== undefined) out.push(`${x},${y}: ${other} and ${b.id}`);
      claimed.set(idx, b.id);
    });
  }
  for (const line of consignments(world)) {
    // (The building it is wanted at may be gone; the harbour it sails to may not.)
    const to = world.buildings.get(line.to);
    if (!to || to.dead) out.push(`consignment sailing to gone ${line.to}`);
  }
  return out;
}

function mayhem(seed: number, ticks: number): number {
  const {world, p0} = strait(seed);
  const rng = new Rng(seed * 104729);
  const keep = new Set(
    [...world.buildings.values()]
      .filter(b => b.type === B.harbour)
      .map(b => b.id),
  );
  const mark = markLedger(world);
  let commands: SimCommand[] = [];
  let shipped = 0;
  const upgrading = new Set<number>();
  for (let t = 0; t < ticks; t++) {
    tickWorld(
      world,
      commands.map(cmd => ({playerId: 0, cmd})),
    );
    commands = [];
    for (const _ of consignments(world)) shipped++;
    for (const b of world.buildings.values()) {
      if (!b.dead && b.state === 1 && isUpgrading(b)) upgrading.add(b.id);
      if (!b.dead && b.sales.length > 0 && b.paused) reach('paused market');
    }
    if (t % 23 === 5) commands = mischief(world, rng, p0, keep, reach);
    // Always something wanted across the river, so that boats keep sailing.
    if (t % 300 === 1) {
      commands.push(
        buildCommand(
          rng.pick([B.market, B.fort, B.shrine, B.woodcutter]),
          p0 + 14 + rng.int(24),
          p0 + 12 + rng.int(30),
        ),
      );
    }
    const where = `seed ${seed} tick ${world.tick}`;
    expect(checkInvariants(world).violations, where).toEqual([]);
    expect(extraChecks(world), where).toEqual([]);
    expect(checkLedger(world, mark), where).toEqual([]);
    if (t === Math.floor(ticks / 2)) {
      const loaded = deserializeWorld(serializeWorld(world));
      for (let i = 0; i < 300; i++) {
        tickWorld(world, []);
        tickWorld(loaded, []);
      }
      expect(hashWorld(loaded), `seed ${seed}`).toBe(hashWorld(world));
    }
  }
  for (let i = 0; i < upgrading.size; i++) reach('upgrade begun');
  return shipped;
}

describe('fuzz: undoing things at random moments leaks nothing', () => {
  let sailed = 0;
  it.each(Array.from({length: SEEDS}, (_, i) => i + FIRST_SEED))(
    'seed %i',
    seed => {
      sailed += mayhem(seed, TICKS);
    },
    600_000,
  );

  it('sailed, or the test meant nothing', () => {
    expect(sailed).toBeGreaterThan(0);
    // Only a run of the usual size says anything about what was reached.
    if (SEEDS >= 4 && TICKS >= 6000) {
      for (const what of [
        'demolished a part-paid site',
        'demolished an upgrade',
        'demolished a staffed workplace',
        'demolished a market on sale',
        'sank a loaded boat',
        'garrison order',
        'upgrade begun',
      ]) {
        expect(reached[what] ?? 0, what).toBeGreaterThan(0);
      }
    }
  });
});
