/** The dead are timed by the sim's clock: a body is under the ground before
 * the sim drops it, however fast the game runs, however slowly the screen
 * draws, and wherever it was when it died. */
import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {
  SAB_BYTES,
  SabReader,
  SabWriter,
  type UnitRow,
} from '../protocol/sabLayout.ts';
import * as Action from '../sim/ids/unitActionEnum.ts';
import * as U from '../sim/ids/unitTypeIdEnum.ts';
import {blankMap} from '../sim/map.ts';
import {CORPSE_TICKS} from '../sim/world.ts';
import type {PeopleLayer, UnitSeen} from './art/peopleLayer.ts';
import {corpseSink, SINK_DEPTH} from './corpseSink.ts';
import {Fog} from './fog.ts';
import type {GoodsLayer} from './goodsLayer.ts';
import {People} from './people.ts';

/** The tick the soldier dies on. */
const DIES = 40;

const soldier = (tick: number): UnitRow => ({
  id: 7,
  x: 20.5,
  y: 20.5,
  maxHp: 40,
  kind: U.ashigaru,
  owner: 1,
  hpPct: tick < DIES ? 255 : 0,
  action: tick < DIES ? Action.idle : Action.dead,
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
});

interface Drawn {
  /** Sim ticks after it died that it was drawn, frame by frame. */
  dead: number[];
}

/**
 * A soldier of another seat, drawn until the sim drops its body, while the
 * game runs at `pace` (a publish every 50 ms of wall time carries that many
 * ticks) and the screen draws a frame every `frameMs`. It is hidden by the
 * fog until wall time `hiddenMs`. The view starts at tick `from`, as one
 * does on a loaded save, whose first publish is the first it sees.
 */
function watch(pace: number, frameMs: number, hiddenMs = 0, from = 0): Drawn {
  const drawn: Drawn = {dead: []};
  const map = blankMap(64);
  const fog = new Fog(64, 0);
  const layer = {
    group: new THREE.Group(),
    heights: () => ({bar: 0.6, middle: 0.24}),
    footing: () => null,
    begin: () => {},
    end: () => {},
    add: (unit: UnitSeen) => {
      if (unit.action === Action.dead) drawn.dead.push(unit.deadTicks ?? 0);
    },
  } as Partial<PeopleLayer> as PeopleLayer;
  const people = new People(map, fog, 0, layer);
  const buffer = new ArrayBuffer(SAB_BYTES);
  const writer = new SabWriter(buffer);
  const reader = new SabReader(buffer);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().makeOrthographic(-100, 100, 100, -100, -100, 100),
  );
  const goods = {} as GoodsLayer;
  let tick = from;
  let publishedAt = 0;
  writer.publish([soldier(tick)], tick);
  for (let now = 0; now < 20_000; now += frameMs) {
    while (publishedAt + 50 <= now) {
      publishedAt += 50;
      tick += pace;
      const gone = tick >= DIES + CORPSE_TICKS;
      writer.publish(gone ? [] : [soldier(tick)], tick);
    }
    reader.poll(now);
    if (now < hiddenMs) fog.update(reader.latest, []);
    else fog.setOpen(true);
    people.frame(reader, now, frustum, goods, pace, now * pace);
    if (tick > DIES + CORPSE_TICKS + 4 * pace) break;
  }
  return drawn;
}

describe('the dead, by the sim’s clock', () => {
  it('lie and then sink all the way under at normal speed', () => {
    const {dead} = watch(1, 1000 / 60);
    expect(dead.length).toBeGreaterThan(0);
    expect(corpseSink(dead[0]!)).toBe(0);
    expect(corpseSink(dead.at(-1)!)).toBe(SINK_DEPTH);
  });

  it('are under before they go at the fastest speed', () => {
    for (const pace of [2, 4]) {
      const {dead} = watch(pace, 1000 / 60);
      expect(corpseSink(dead.at(-1)!), `at ${pace}x`).toBe(SINK_DEPTH);
    }
  });

  it('keep time on a screen that draws slowly', () => {
    // Five frames a second: each frame's time is cut to a tenth of a second
    // where the view keeps its own clock, so that one would fall behind.
    const {dead} = watch(1, 200);
    expect(corpseSink(dead.at(-1)!)).toBe(SINK_DEPTH);
  });

  it('lie their time out on a save loaded after they fell', () => {
    // Loaded a second after the death, at the save's own tick: the body
    // has the four seconds it has left to lie and go under, not none.
    const {dead} = watch(1, 1000 / 60, 0, DIES + 20);
    expect(dead[0]).toBe(0);
    expect(Math.max(...dead)).toBeLessThan(CORPSE_TICKS - 20 + 1);
    const lying = dead.filter(d => corpseSink(d) === 0).length;
    // Lying until the sink starts: about three seconds' frames at 60 a second.
    expect(lying).toBeGreaterThan(100);
  });

  it('have been sinking all along when found in the fog', () => {
    // Out of sight when it dies and for three seconds after.
    const {dead} = watch(1, 1000 / 60, (DIES / 20 + 3) * 1000);
    expect(dead.length).toBeGreaterThan(0);
    expect(dead[0]!).toBeGreaterThan(50);
    expect(corpseSink(dead.at(-1)!)).toBe(SINK_DEPTH);
  });
});
