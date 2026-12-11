import {
  differs,
  oracleProperty,
  pass,
  violation,
  type GeneratedHistories,
  type Observation,
  type Verdict,
} from '@tanstack/oracles';
/**
 * This oracle owns what a solo seat is shown of its rivals' buildings under
 * the fog: the walls the view draws, and the building a pointer picks,
 * checked frame by frame on `Buildings` drawing with a seat's `Fog`. It owns
 * the fog's memory of buildings (`src/render/fog.ts`) and the rule it shares
 * with the server (`src/protocol/buildingMemory.ts`).
 *
 * ```ts
 * // a rival's site seen at a fifth built, then out of sight
 * fog.update(units, live); buildings.update(live) // → still drawn a fifth built, however far it has gone up since
 * // a rival's site laid on ground seen before, never in sight since
 * buildings.update(live) // → not drawn, and a pointer on it picks nothing
 * // a rival's building burnt down out of sight
 * buildings.update(live) // → still standing, until its ground is in sight again
 * // in sight, the seat's own, or the fog lifted
 * buildings.update(live) // → drawn as it is now
 * ```
 *
 * Why does a building drawn on ground the seat has seen not show what the
 * game says it is? In a multiplayer match the server never sends it: each
 * seat is told its rivals' buildings as it last saw them. A solo game runs
 * the sim beside the view, and the view is handed every building as it is.
 * Ground that is explored but out of sight is the gap between those two: the
 * fog draws it, and whatever stands on it must be the seat's memory, not the
 * world.
 *
 * Two parts carry the laws. *In sight* is a building with any tile of its
 * ground lit by the seat now. The *memory* is, for each rival building, the
 * building as it stood the last time it was in sight; it is forgotten when
 * its ground is in sight and the building is gone.
 *
 * Frozen. For every rival building out of sight that the seat has seen, the
 * view draws it, and a pointer picks it, as it stood when last in sight.
 * Unknown. For every rival building that has never been in sight, the view
 * draws nothing of it and picks nothing there, explored ground or not. Gone
 * out of sight. For every rival building lost out of sight, the view draws
 * it until its ground is in sight again, and then nothing. Live. For every
 * building in sight, every one of the seat's own, and every one once the fog
 * has lifted, the view draws it as it is now. The authority is the rule the
 * server keeps for every seat (`server/src/sync.ts`): "ground and buildings
 * by *memory*, frozen at last sight: a camp does not walk away, but nor do
 * you watch it being built from across the map"; and "destroyed out of
 * sight, the memory holds until we look again". Decision by Erik Arvidsson
 * (GitHub arv), 2026-12-11: a solo game and a replay keep the same rule.
 *
 * The model reads the history alone: which building stands in each of four
 * plots at each step, and where the seat's scout stands, on one plot or far
 * from all of them, so that what is in sight is never a question of
 * distances. It works out the roster the seat may know. The driver runs the
 * real `Fog` and `Buildings`, with the art stubbed to record what is drawn,
 * and runs a second `Buildings` with no fog over the model's roster: the
 * check compares the two drawings and the two picks, so a drawing is never
 * restated here. Order is free: draws are compared as sorted lists.
 *
 * The scout is the only thing that lights ground: a rival's man, or one of
 * the seat's lying dead, on a plot lights nothing. A replay's fog, which
 * keeps a second seat's sight beside the first, is generated too. The
 * driver lays the buildings again as the match view does: when the roster
 * changed, the fog lifted, or the fog's update says the seat's knowledge
 * may have changed.
 *
 * Limits. Only walls are compared: piles, bars, smoke and glow are drawn
 * only in sight, by other code. Buildings that leave the roster are not let
 * down (`settle` off), so a collapse is not judged. The fog lifts at most
 * once and never closes again, and the seat watched never changes: a
 * replay's switch between seats is not generated. Nothing is judged before the sim's
 * first units are published, nor in a multiplayer view, which is told its
 * buildings as the server lets it know them. The map is flat and empty.
 */
import fc from 'fast-check';
import * as THREE from 'three';
import type {BuildingSnap} from '../src/protocol/messages.ts';
import {SAB_BYTES, SabReader, SabWriter} from '../src/protocol/sabLayout.ts';
import type {UnitRow} from '../src/protocol/sabLayout.ts';
import {previewBuilding} from '../src/protocol/snapshot.ts';
import {Buildings} from '../src/render/buildings.ts';
import {Fog} from '../src/render/fog.ts';
import * as Type from '../src/sim/ids/buildingTypeIdEnum.ts';
import type {BuildingTypeId, EntityId} from '../src/sim/ids/types.ts';
import * as UnitAction from '../src/sim/ids/unitActionEnum.ts';
import * as U from '../src/sim/ids/unitTypeIdEnum.ts';
import {blankMap} from '../src/sim/map.ts';

// ---------------------------------------------------------------------------
// Histories
// ---------------------------------------------------------------------------

/** What stands on a plot at one step: nothing, a site so far built, or a
 * finished building. `life` tells two buildings on one plot apart: a new one
 * is a new id. */
interface Standing {
  kind: 'none' | 'site' | 'built';
  /** Quarters built, for a site. */
  quarters: number;
  life: number;
}

interface Step {
  /** The plot the scout stands on, or -1 for far from all of them. */
  scout: number;
  /** A plot a rival's man stands on, and one where one of the seat's lies
   * dead, or -1: neither lights it for the seat. */
  rival: number;
  fallen: number;
  /** The rivals' plots. */
  rivals: Standing[];
  /** The seat's own plot. */
  own: Standing;
  /** The fog lifts at this step, for good (the match decided, or the seat
   * out of it). */
  lift: boolean;
  /** The fog is worked out at this step. The view does it on its own clock,
   * not with each new roster: between two, the buildings are laid by the
   * sight last worked out. The first step always works it out, as the view
   * does when it opens. */
  sample: boolean;
}

interface History {
  /** A replay's view, which keeps every seat's sight so that another can be
   * watched: the seat watched is the same. */
  replay: boolean;
  steps: Step[];
}

const PLOTS = 4;
const SIZE = 64;
/** Rivals' plots, twenty tiles apart: a scout on one sees no other. */
/** The plot in sight at step k: the scout's, as the fog last worked it out. */
function sightAt(plan: History, k: number): number {
  let j = k;
  while (j > 0 && !plan.steps[j]!.sample) j--;
  return plan.steps[j]!.scout;
}

const RIVAL_AT: readonly (readonly [number, number])[] = [
  [10, 10],
  [30, 10],
  [10, 30],
  [30, 30],
];
/** The seat's own plot, and where the scout stands far from every rival. */
const OWN_AT = [52, 40] as const;
const AWAY = [55, 55] as const;

const standingArb: fc.Arbitrary<Standing> = fc.record({
  kind: fc.constantFrom<Standing['kind']>('none', 'site', 'built'),
  quarters: fc.integer({min: 0, max: 3}),
  life: fc.integer({min: 0, max: 1}),
});

const plotArb = fc.integer({min: -1, max: PLOTS - 1});

const stepArb: fc.Arbitrary<Step> = fc.record({
  scout: plotArb,
  rival: plotArb,
  fallen: plotArb,
  rivals: fc.array(standingArb, {minLength: PLOTS, maxLength: PLOTS}),
  own: standingArb,
  lift: fc.boolean(),
  sample: fc.boolean(),
});

const historyArb: fc.Arbitrary<History> = fc.record({
  replay: fc.boolean(),
  steps: fc.array(stepArb, {minLength: 1, maxLength: 8}),
});

// ---------------------------------------------------------------------------
// The roster as the game has it (live), shared by the model and the driver
// ---------------------------------------------------------------------------

/** Each building as it stands, made once: a building that has not changed
 * is the same object from one step to the next, as in the shell's mirror,
 * whose roster changes only by the buildings that do. */
const made = new Map<string, BuildingSnap>();

function snapOf(
  s: Standing,
  id: EntityId,
  owner: number,
  [x, y]: readonly [number, number],
  type: BuildingTypeId,
): BuildingSnap | null {
  if (s.kind === 'none') return null;
  const key = `${id} ${s.kind} ${s.quarters}`;
  let b = made.get(key);
  if (!b) {
    b = previewBuilding(id, type, owner, x, y);
    if (s.kind === 'site') b = {...b, state: 0, build01: s.quarters / 4};
    made.set(key, b);
  }
  return b;
}

/** A plot's building's id: its plot and its life. */
const idOf = (plot: number, life: number): EntityId => 100 + plot * 10 + life;
const OWN_PLOT = PLOTS;

/** Every building the game has at a step, the seat's own first. */
function live(step: Step): BuildingSnap[] {
  const out: BuildingSnap[] = [];
  const own = snapOf(
    step.own,
    idOf(OWN_PLOT, step.own.life),
    0,
    OWN_AT,
    Type.woodcutter,
  );
  if (own) out.push(own);
  step.rivals.forEach((s, plot) => {
    const b = snapOf(s, idOf(plot, s.life), 1, RIVAL_AT[plot]!, Type.quarry);
    if (b) out.push(b);
  });
  return out;
}

// ---------------------------------------------------------------------------
// The model: the roster the seat may know, step by step
// ---------------------------------------------------------------------------

interface Expected {
  /** By step, the buildings the view may show, by id. */
  rosters: BuildingSnap[][];
}

/** The plot a rival building stands on. */
const plotOf = (b: BuildingSnap): number =>
  RIVAL_AT.findIndex(([x, y]) => x === b.x && y === b.y);

/**
 * The server's rule: a rival building in sight is remembered as it is, one
 * remembered whose ground is in sight and is gone is forgotten, and the rest
 * of the memory holds. The seat's own, and all once the fog lifts, are live.
 */
function expectation(plan: History): Expected {
  const memory = new Map<EntityId, BuildingSnap>();
  let lifted = false;
  const rosters = plan.steps.map((step, k) => {
    lifted ||= step.lift;
    const now = live(step);
    if (lifted) return now;
    const sight = sightAt(plan, k);
    const inSight = (b: BuildingSnap): boolean => plotOf(b) === sight;
    const alive = new Set(now.map(b => b.id));
    for (const b of now) {
      if (b.owner !== 0 && inSight(b)) memory.set(b.id, b);
    }
    for (const [id, b] of memory) {
      if (!alive.has(id) && inSight(b)) memory.delete(id);
    }
    return [...now.filter(b => b.owner === 0), ...memory.values()];
  });
  return {rosters};
}

// ---------------------------------------------------------------------------
// The driver
// ---------------------------------------------------------------------------

/** One stand-in model for each thing the kit is asked for, by its name and
 * what it was asked with: two drawings compare by these names. */
function stubKit(): unknown {
  const made = new Map<string, unknown>();
  const geometry = new THREE.BufferGeometry();
  return new Proxy(
    {revision: 0, isField: () => false, dugStage: () => undefined},
    {
      get(target: Record<string, unknown>, key: string) {
        if (key in target) return target[key];
        return (...args: unknown[]) => {
          const tag = `${key}(${args.join()})`;
          if (!made.has(tag)) {
            made.set(tag, {
              tag,
              geometry,
              height: 1,
              chimney: null,
              hearth: null,
              triangles: 1,
            });
          }
          return made.get(tag);
        };
      },
    },
  );
}

/** The plot a drawing stands on, by where its matrix puts it: the rivals'
 * in order, then the seat's own, then anywhere else. */
function plotAt(m: THREE.Matrix4): number {
  const x = m.elements[12]!;
  const z = m.elements[14]!;
  const plot = [...RIVAL_AT, OWN_AT].findIndex(
    ([px, py]) => Math.hypot(px + 1 - x, py + 1 - z) < 6,
  );
  return plot < 0 ? PLOTS + 1 : plot;
}

/** Art that draws nothing and writes down each wall it is asked for, by
 * plot. */
function stubArt(drawn: string[][]): unknown {
  const row = (m: THREE.Matrix4): string =>
    m.elements.map(n => n.toFixed(3)).join();
  return new Proxy(
    {
      kit: stubKit(),
      group: new THREE.Group(),
      water: {frame() {}},
      placing: (x: number, y: number, z: number, turn: number) =>
        new THREE.Matrix4()
          .makeRotationY(turn)
          .setPosition(new THREE.Vector3(x, y, z)),
      begin() {
        drawn.length = 0;
        for (let i = 0; i < PLOTS + 2; i++) drawn.push([]);
      },
      add(model: {tag: string}, matrix: THREE.Matrix4, tint: THREE.Color) {
        drawn[plotAt(matrix)]!.push(
          `add ${model.tag} ${row(matrix)} ${tint.getHexString()}`,
        );
      },
      addRising(
        id: string | number,
        model: {tag: string},
        matrix: THREE.Matrix4,
        tint: THREE.Color,
        level: number,
      ) {
        drawn[plotAt(matrix)]!.push(
          `rising ${id} ${model.tag} ${row(matrix)} ${tint.getHexString()} ${level.toFixed(3)}`,
        );
      },
    },
    {
      get: (target: Record<string, unknown>, key: string) =>
        key in target ? target[key] : () => undefined,
    },
  );
}

const nothing = new Proxy({}, {get: () => () => undefined});

/** A frustum that holds the whole map. */
const everywhere = new THREE.Frustum(
  ...Array.from(
    {length: 6},
    () => new THREE.Plane(new THREE.Vector3(1, 0, 0), 1e9),
  ),
);

/** One view of the buildings: the art it draws with, and what it drew. */
function viewOf(fog: Fog): {buildings: Buildings; drawn: string[][]} {
  const drawn: string[][] = [];
  const buildings = new Buildings(
    blankMap(SIZE),
    fog,
    0,
    stubArt(drawn) as ConstructorParameters<typeof Buildings>[3],
    {
      piles: () => ({}) as never,
      smoke: nothing as never,
      fire: nothing as never,
    },
  );
  return {buildings, drawn};
}

/** A man standing at a plot's middle, or far from every plot. */
function man(id: number, plot: number, owner: number, action = 0): UnitRow {
  const [x, y] = plot < 0 ? AWAY : RIVAL_AT[plot]!.map(n => n + 1);
  return {
    id,
    x: x!,
    y: y!,
    maxHp: 40,
    kind: U.settler,
    owner,
    hpPct: 255,
    action,
    order: 0,
    profession: 0,
    carryGood: 0,
    carryCount: 0,
    secondGood: 0,
    secondCount: 0,
    rank: 0,
    ammo: 0,
    facing: 0,
    targetDist: 0,
    flags: 0,
  };
}

/** What a pointer straight down on each plot picks. */
function picks(buildings: Buildings): EntityId[] {
  return [...RIVAL_AT, OWN_AT].map(([x, y]) => {
    const ray = new THREE.Ray(
      new THREE.Vector3(x + 1, 50, y + 1),
      new THREE.Vector3(0, -1, 0),
    );
    return buildings.hit(ray).id;
  });
}

/** Whether a roster differs from the last: a building come, gone, or made
 * anew. */
function changed(
  was: ReadonlyMap<EntityId, BuildingSnap>,
  now: ReadonlyMap<EntityId, BuildingSnap>,
): boolean {
  if (was.size !== now.size) return true;
  for (const [id, b] of now) if (was.get(id) !== b) return true;
  return false;
}

function driver(
  plan: History,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  const errors: string[] = [];
  try {
    run(plan, observe);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  } finally {
    observe('errors', errors);
  }
}

function run(
  plan: History,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  const buffer = new ArrayBuffer(SAB_BYTES);
  const writer = new SabWriter(buffer);
  const reader = new SabReader(buffer);
  const fog = new Fog(SIZE, 0, undefined, plan.replay ? [1] : []);
  const seat = viewOf(fog);
  // Never updated, so never on: it hides nothing.
  const all = viewOf(new Fog(SIZE, 0));
  const {rosters} = expectation(plan);
  let shown = new Map<EntityId, BuildingSnap>();
  plan.steps.forEach((step, k) => {
    const men = [man(1, step.scout, 0), man(2, step.rival, 1)];
    if (step.fallen >= 0) men.push(man(3, step.fallen, 0, UnitAction.dead));
    writer.publish(men, k + 1);
    reader.poll(k + 1);
    // As the match view goes about it: the fog is worked out again, and the
    // buildings are laid again when the roster changed, the fog lifted, or
    // the fog says what the seat knows of them may have.
    const lifted = step.lift && fog.setOpen(true);
    const now = new Map(live(step).map(b => [b.id, b]));
    const learnt =
      (k === 0 || step.sample) && fog.update(reader.latest, now.values());
    if (lifted || learnt || changed(shown, now)) {
      seat.buildings.update(now, false);
    }
    shown = now;
    seat.buildings.frame(
      (k + 1) * 1000,
      nothing as never,
      nothing as never,
      everywhere,
    );
    observe(
      `step ${k} drawn`,
      seat.drawn.map(d => [...d].sort()),
    );
    observe(`step ${k} picks`, picks(seat.buildings));
    all.buildings.update(new Map(rosters[k]!.map(b => [b.id, b])), false);
    all.buildings.frame(
      (k + 1) * 1000,
      nothing as never,
      nothing as never,
      everywhere,
    );
    observe(
      `step ${k} known drawn`,
      all.drawn.map(d => [...d].sort()),
    );
    observe(`step ${k} known picks`, picks(all.buildings));
  });
}

// ---------------------------------------------------------------------------
// The check
// ---------------------------------------------------------------------------

function seen(trace: readonly Observation[], checkpoint: string): unknown {
  return trace.find(o => o.checkpoint === checkpoint)?.value;
}

const FROZEN = 'frozen';
const UNKNOWN = 'unknown';
const GONE = 'gone out of sight';
const LIVE = 'live';

/** Whether a law speaks to a plot at a step: plots 0 to 3 are the rivals',
 * 4 the seat's own, 5 anywhere else. */
type Speaks = (plan: History, k: number, plot: number) => boolean;

/** Index into a per-plot observation. */
const atPlot = (value: unknown, plot: number): unknown =>
  Array.isArray(value) ? value[plot] : value;

/**
 * Compare, at each plot and step a law speaks to, what the seat's view drew
 * and picked with what a view with no fog drew and picked of the roster the
 * seat may know.
 */
function judge(
  plan: History,
  trace: readonly Observation[],
  law: string,
  speaks: Speaks,
): Verdict {
  const errors = seen(trace, 'errors');
  if (!Array.isArray(errors) || errors.length > 0) {
    return violation('errors', 'production threw', law, {
      actual: errors,
      expected: [],
    });
  }
  for (let k = 0; k < plan.steps.length; k++) {
    for (let plot = 0; plot < PLOTS + 2; plot++) {
      if (!speaks(plan, k, plot)) continue;
      const v =
        differs(
          `step ${k} drawn`,
          law,
          atPlot(seen(trace, `step ${k} drawn`), plot),
          atPlot(seen(trace, `step ${k} known drawn`), plot),
        ) ??
        (plot <= PLOTS
          ? differs(
              `step ${k} picks`,
              law,
              atPlot(seen(trace, `step ${k} picks`), plot),
              atPlot(seen(trace, `step ${k} known picks`), plot),
            )
          : undefined);
      if (v) return v;
    }
  }
  return pass;
}

// What each step holds, from the plan alone.

const liftedBy = (plan: History, k: number): boolean =>
  plan.steps.slice(0, k + 1).some(s => s.lift);

/** The life of a rival plot's building at each step up to k, or null. */
const livesOf = (plan: History, k: number, plot: number): (number | null)[] =>
  plan.steps
    .slice(0, k + 1)
    .map(s => (s.rivals[plot]!.kind === 'none' ? null : s.rivals[plot]!.life));

/** Whether the building standing on a rival plot at step k was in sight at
 * an earlier step of its life. */
function seenBefore(plan: History, k: number, plot: number): boolean {
  const lives = livesOf(plan, k, plot);
  for (let j = k - 1; j >= 0 && lives[j] === lives[k]; j--) {
    if (sightAt(plan, j) === plot) return true;
  }
  return false;
}

/** Whether the building standing on a rival plot at step j was in sight at
 * j or earlier in its life. */
function seenBy(plan: History, j: number, plot: number): boolean {
  const lives = livesOf(plan, j, plot);
  for (let i = j; i >= 0 && lives[i] === lives[j]; i--) {
    if (sightAt(plan, i) === plot) return true;
  }
  return false;
}

const rival = (plot: number): boolean => plot < PLOTS;
const inSightAt = (plan: History, k: number, plot: number): boolean =>
  sightAt(plan, k) === plot;
const stands = (plan: History, k: number, plot: number): boolean =>
  plan.steps[k]!.rivals[plot]!.kind !== 'none';

/** A rival building seen on a plot is gone by step k, and the plot has not
 * been in sight since it went. */
function lost(plan: History, k: number, plot: number): boolean {
  const lives = livesOf(plan, k, plot);
  for (let j = k - 1; j >= 0; j--) {
    if (lives[j] !== null && lives[j] !== lives[k]) {
      return seenBy(plan, j, plot);
    }
    if (inSightAt(plan, j, plot)) return false;
  }
  return false;
}

const speaks: Record<string, Speaks> = {
  [FROZEN]: (plan, k, plot) =>
    rival(plot) &&
    !liftedBy(plan, k) &&
    stands(plan, k, plot) &&
    !inSightAt(plan, k, plot) &&
    seenBefore(plan, k, plot),
  [UNKNOWN]: (plan, k, plot) =>
    rival(plot) &&
    !liftedBy(plan, k) &&
    stands(plan, k, plot) &&
    !inSightAt(plan, k, plot) &&
    !seenBefore(plan, k, plot),
  [GONE]: (plan, k, plot) =>
    rival(plot) && !liftedBy(plan, k) && lost(plan, k, plot),
  [LIVE]: (plan, k, plot) =>
    liftedBy(plan, k) ||
    plot === PLOTS ||
    (rival(plot) && inSightAt(plan, k, plot)),
};

// ---------------------------------------------------------------------------
// Reach
// ---------------------------------------------------------------------------

const S_FROZEN = 'a rival building out of sight, seen before';
const S_FROZEN_CHANGED = 'a remembered building that changed out of sight';
const S_CHANGED_BETWEEN =
  'a building changed in sight between two workings of the fog';
const S_UNKNOWN = 'a rival building never in sight, on explored ground';
const S_GONE_HIDDEN = 'a building lost out of sight, its ground unseen';
const S_GONE_SEEN = 'a building lost out of sight, its ground seen again';
const S_LIFTED = 'the fog lifted over a remembered building';
const S_REPLAY_LIFTED = 'a replay’s fog lifted';
const S_UNLIT = 'a rival’s man, or the seat’s fallen, on a plot not in sight';

/** Whether the scout has stood on a plot at or before step k. */
const explored = (plan: History, k: number, plot: number): boolean =>
  plan.steps.slice(0, k + 1).some((_, j) => sightAt(plan, j) === plot);

function reached(plan: History): string[] {
  const states = new Set<string>();
  plan.steps.forEach((step, k) => {
    const lifted = liftedBy(plan, k);
    if (lifted && plan.replay) states.add(S_REPLAY_LIFTED);
    for (const plot of [step.rival, step.fallen]) {
      if (
        !lifted &&
        plot >= 0 &&
        plot !== sightAt(plan, k) &&
        stands(plan, k, plot)
      ) {
        states.add(S_UNLIT);
      }
    }
    RIVAL_AT.forEach((_, plot) => {
      const prev = plan.steps[k - 1]?.rivals[plot];
      const now = step.rivals[plot]!;
      if (
        !lifted &&
        !step.sample &&
        prev &&
        inSightAt(plan, k, plot) &&
        now.kind !== 'none' &&
        (prev.kind !== now.kind ||
          prev.quarters !== now.quarters ||
          prev.life !== now.life)
      ) {
        states.add(S_CHANGED_BETWEEN);
      }
      if (lifted) {
        if (stands(plan, k, plot) && seenBefore(plan, k, plot)) {
          states.add(S_LIFTED);
        }
        return;
      }
      if (speaks[FROZEN]!(plan, k, plot)) {
        states.add(S_FROZEN);
        if (prev!.kind !== now.kind || prev!.quarters !== now.quarters) {
          states.add(S_FROZEN_CHANGED);
        }
      }
      if (speaks[UNKNOWN]!(plan, k, plot) && explored(plan, k, plot)) {
        states.add(S_UNKNOWN);
      }
      if (speaks[GONE]!(plan, k, plot)) {
        states.add(inSightAt(plan, k, plot) ? S_GONE_SEEN : S_GONE_HIDDEN);
      }
    });
  });
  return [...states];
}

const away = (rivals: Standing[], own: Standing = NONE): Step => ({
  scout: -1,
  rival: -1,
  fallen: -1,
  rivals,
  own,
  lift: false,
  sample: true,
});
const at = (plot: number, rivals: Standing[]): Step => ({
  ...away(rivals),
  scout: plot,
});
const NONE: Standing = {kind: 'none', quarters: 0, life: 0};
const site = (quarters: number, life = 0): Standing => ({
  kind: 'site',
  quarters,
  life,
});
const BUILT: Standing = {kind: 'built', quarters: 0, life: 0};
const only = (s: Standing): Standing[] => [s, NONE, NONE, NONE];

const histories: GeneratedHistories<History> = {
  arbitrary: historyArb,
  states: [
    S_FROZEN,
    S_FROZEN_CHANGED,
    S_CHANGED_BETWEEN,
    S_UNKNOWN,
    S_GONE_HIDDEN,
    S_GONE_SEEN,
    S_LIFTED,
    S_REPLAY_LIFTED,
    S_UNLIT,
  ],
  runs: 60,
  fixedSeeds: [20261211],
  bases: 1,
  constructed: [
    {
      name: 'a site seen, then built up out of sight',
      enters: [S_FROZEN, S_FROZEN_CHANGED],
      build: (): History => ({
        replay: false,
        steps: [
          at(0, only(site(1))),
          away(only(site(1))),
          away(only(site(3))),
          away(only(BUILT)),
        ],
      }),
    },
    {
      name: 'a site built up in sight just before the scout left',
      enters: [S_CHANGED_BETWEEN, S_FROZEN, S_FROZEN_CHANGED],
      build: (): History => ({
        replay: false,
        steps: [
          at(0, only(site(1))),
          {...at(0, only(site(2))), sample: false},
          away(only(site(2))),
          {...away(only(site(3))), sample: false},
        ],
      }),
    },
    {
      name: 'a site laid on ground seen before',
      enters: [S_UNKNOWN],
      build: (): History => ({
        replay: false,
        steps: [at(0, only(NONE)), away(only(site(0))), away(only(site(2)))],
      }),
    },
    {
      name: 'burnt down out of sight, then looked at',
      enters: [S_FROZEN, S_GONE_HIDDEN, S_GONE_SEEN],
      build: (): History => ({
        replay: false,
        steps: [
          at(0, only(BUILT)),
          away(only(BUILT)),
          away(only(NONE)),
          at(0, only(NONE)),
          away(only(NONE)),
        ],
      }),
    },
    {
      name: 'rebuilt out of sight',
      enters: [S_FROZEN, S_UNKNOWN, S_GONE_HIDDEN],
      build: (): History => ({
        replay: false,
        steps: [at(0, only(BUILT)), away(only(BUILT)), away(only(site(1, 1)))],
      }),
    },
    {
      name: 'a rival’s man and the seat’s fallen beside rival sites',
      enters: [S_UNLIT, S_UNKNOWN],
      build: (): History => ({
        replay: false,
        steps: [
          at(0, [NONE, NONE, NONE, NONE]),
          at(1, [NONE, NONE, NONE, NONE]),
          {...away([site(1), site(2), NONE, NONE]), rival: 0, fallen: 1},
        ],
      }),
    },
    {
      name: 'a replay’s fog lifts over a remembered site',
      enters: [S_FROZEN, S_LIFTED, S_REPLAY_LIFTED],
      build: (): History => ({
        replay: true,
        steps: [
          at(0, only(site(1))),
          away(only(site(2))),
          {...away(only(site(3))), lift: true},
          away(only(BUILT)),
        ],
      }),
    },
    {
      name: 'the fog lifts over a remembered site',
      enters: [S_FROZEN, S_LIFTED],
      build: (): History => ({
        replay: false,
        steps: [
          at(0, only(site(1))),
          away(only(site(2))),
          {...away(only(site(3)), BUILT), lift: true},
          away(only(BUILT)),
        ],
      }),
    },
  ],
};

// ---------------------------------------------------------------------------
// The laws
// ---------------------------------------------------------------------------

const AUTHORITY =
  'server/src/sync.ts: "ground and buildings by memory, frozen at last sight — a camp does not walk away, but nor do you watch it being built from across the map"; "Destroyed out of sight, the memory holds until we look again." Decision by Erik Arvidsson (GitHub arv), 2026-12-11: a solo game and a replay keep the same rule.';
const LIMITS =
  'Walls and picks only; no collapse (settle off); the fog lifts at most once; one seat watched, no replay switch; a flat, empty map.';

const swap =
  (checkpoint: string, value: unknown) =>
  (trace: readonly Observation[]): Observation[] =>
    trace.map(o => (o.checkpoint === checkpoint ? {checkpoint, value} : o));

/** The drawing at step k of another step j of the same history. */
const drawnOf =
  (k: number, j: number) =>
  (trace: readonly Observation[]): Observation[] =>
    swap(`step ${k} drawn`, seen(trace, `step ${j} known drawn`))(trace);

const common = {
  histories,
  model: expectation,
  reached,
  driver,
};

oracleProperty<History, Expected>({
  id: 'fogMemory.frozen',
  // Remembering the seat's own buildings too would change no drawing, only
  // the work: the memory is of rivals.
  work: {ratio: 1.29},
  owns: [
    'src/render/fog.ts#Fog.update',
    'src/render/fog.ts#Fog.known',
    'src/protocol/buildingMemory.ts',
  ],
  law: {
    statement:
      'For every rival building out of sight that the seat has seen, the view draws it, and a pointer picks it, as it stood when last in sight.',
    authority: AUTHORITY,
    limits: LIMITS,
  },
  ...common,
  check: (plan, trace) => judge(plan, trace, FROZEN, speaks[FROZEN]!),
  calibrations: [
    {
      name: 'the site drawn as built up out of sight',
      law: FROZEN,
      history: {constructed: 'a site seen, then built up out of sight'},
      // Step 2's site, three quarters built, drawn where only a quarter was
      // seen.
      corrupt: swap('step 2 drawn', [
        ['rising 100 model(4,) 0.750'],
        [],
        [],
        [],
        [],
        [],
      ]),
    },
    {
      name: 'the site drawn as it was before its last change in sight',
      law: FROZEN,
      history: {
        constructed: 'a site built up in sight just before the scout left',
      },
      corrupt: drawnOf(3, 0),
    },
  ],
});

oracleProperty<History, Expected>({
  id: 'fogMemory.unknown',
  owns: [
    'src/render/fog.ts#Fog.update',
    'src/render/fog.ts#Fog.known',
    'src/protocol/buildingMemory.ts',
  ],
  law: {
    statement:
      'For every rival building that has never been in sight, the view draws nothing of it and a pointer picks nothing there, explored ground or not.',
    authority: AUTHORITY,
    limits: LIMITS,
  },
  ...common,
  check: (plan, trace) => judge(plan, trace, UNKNOWN, speaks[UNKNOWN]!),
  calibrations: [
    {
      name: 'a pick on the new site',
      law: UNKNOWN,
      history: {constructed: 'a site laid on ground seen before'},
      corrupt: swap('step 1 picks', [idOf(0, 0), -1, -1, -1, -1]),
    },
  ],
});

oracleProperty<History, Expected>({
  id: 'fogMemory.gone',
  owns: [
    'src/render/fog.ts#Fog.update',
    'src/render/fog.ts#Fog.known',
    'src/protocol/buildingMemory.ts',
  ],
  law: {
    statement:
      'For every rival building lost out of sight, the view draws it until its ground is in sight again, and then nothing.',
    authority: AUTHORITY,
    limits: LIMITS,
  },
  ...common,
  check: (plan, trace) => judge(plan, trace, GONE, speaks[GONE]!),
  calibrations: [
    {
      name: 'the burnt building gone before it was looked at',
      law: GONE,
      history: {constructed: 'burnt down out of sight, then looked at'},
      corrupt: trace =>
        swap('step 2 drawn', seen(trace, 'step 3 drawn'))(trace),
    },
  ],
});

oracleProperty<History, Expected>({
  id: 'fogMemory.live',
  owns: [
    'src/render/fog.ts#Fog.update',
    'src/render/fog.ts#Fog.known',
    'src/protocol/buildingMemory.ts',
  ],
  law: {
    statement:
      'For every building in sight, every one of the seat’s own, and every one once the fog has lifted, the view draws it as it is now.',
    authority: AUTHORITY,
    limits: LIMITS,
  },
  ...common,
  check: (plan, trace) => judge(plan, trace, LIVE, speaks[LIVE]!),
  calibrations: [
    {
      name: 'the remembered site kept after the fog lifted',
      law: LIVE,
      history: {constructed: 'the fog lifts over a remembered site'},
      corrupt: drawnOf(2, 1),
    },
  ],
});
