/**
 * How long a tick takes in a big town. A measurement, not a check, so it
 * runs only when asked for:
 *
 *   SERF_SCALE=1 pnpm exec vitest run src/sim/debug/scale.test.ts \
 *     --reporter=verbose
 */
import {it} from 'vitest';
import {fieldCounts} from '../routing.ts';
import {SYSTEMS} from '../systems/index.ts';
import {isCarrier, jobsSlice} from '../systems/logisticsJobs.ts';
import {isWalking} from '../systems/movement.ts';
import {getSlice} from '../systems/system.ts';
import {tickWorld} from '../tick.ts';
import {checkInvariants} from './invariants.ts';
import {drainKilns, plantForests, town} from './town.ts';

const WARM_UP = 20 * 90;
const MEASURED = 20 * 60 * 4;

// The sim's typecheck has no Node types, so the variable is read by hand.
const {process} = globalThis as {
  process?: {env: Record<string, string | undefined>};
};
const asked = process?.env['SERF_SCALE'];

it.skipIf(!asked)(
  'ticks a town of 500 carriers',
  () => {
    const world = town();
    const stress = (t: number): void => {
      if (t % (20 * 5) === 0) drainKilns(world);
      if (t % (20 * 60) === 0 && t > 0) plantForests(world);
    };
    for (let t = 0; t < WARM_UP; t++) {
      stress(t);
      tickWorld(world, []);
    }
    const builtBefore = fieldCounts(world).built;

    const spent = new Map<string, number>();
    const worst = new Map<string, number>();
    for (const system of SYSTEMS) {
      const tick = system.tick?.bind(system);
      if (!tick) continue;
      system.tick = (w, rng) => {
        const from = performance.now();
        tick(w, rng);
        const took = performance.now() - from;
        spent.set(system.name, (spent.get(system.name) ?? 0) + took);
        worst.set(system.name, Math.max(worst.get(system.name) ?? 0, took));
      };
    }

    const times: number[] = [];
    let carriers = 0;
    let busy = 0;
    let walking = 0;
    let samples = 0;
    for (let t = 0; t < MEASURED; t++) {
      stress(t);
      const from = performance.now();
      tickWorld(world, []);
      times.push(performance.now() - from);
      if (t % 100 !== 0) continue;
      samples++;
      carriers += [...world.units.values()].filter(isCarrier).length;
      busy += getSlice(world, jobsSlice).size;
      walking += [...world.units.values()].filter(isWalking).length;
    }

    const sorted = [...times].sort((a, b) => a - b);
    const at = (q: number): string =>
      sorted[Math.floor(q * (sorted.length - 1))]!.toFixed(2);
    const mean = times.reduce((a, b) => a + b, 0) / times.length;
    const each = [...spent]
      .map(([name, ms]) => [name, ms / MEASURED] as const)
      .filter(([, ms]) => ms > 0.005)
      .sort((a, b) => b[1] - a[1])
      .map(
        ([name, ms]) =>
          `${name} ${ms.toFixed(2)} (worst ${worst.get(name)!.toFixed(1)})`,
      );
    const states = new Map<string, number>();
    for (const b of world.buildings.values()) {
      const key = `${b.type}:${b.state}:${b.status}`;
      states.set(key, (states.get(key) ?? 0) + 1);
    }
    console.log(
      [
        `buildings ${world.buildings.size}, people ${world.units.size}`,
        `carriers ${(carriers / samples).toFixed(0)}, on jobs ${(busy / samples).toFixed(0)}, people walking ${(walking / samples).toFixed(0)}`,
        `ms a tick: mean ${mean.toFixed(2)}, median ${at(0.5)}, p95 ${at(0.95)}, p99 ${at(0.99)}, worst ${at(1)}`,
        `by system: ${each.join(', ')}`,
        `fields held ${fieldCounts(world).held}, built a tick ${((fieldCounts(world).built - builtBefore) / MEASURED).toFixed(2)}`,
        `type:state:status ${[...states].map(e => e.join('=')).join(' ')}`,
        `violations ${checkInvariants(world).violations.slice(0, 3).join('; ') || 'none'}`,
      ].join('\n'),
    );
  },
  600_000,
);
