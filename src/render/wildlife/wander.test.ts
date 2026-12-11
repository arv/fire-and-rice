import {describe, expect, it} from 'vitest';
import * as Node from '../../sim/ids/nodeIdEnum.ts';
import * as PathLevel from '../../sim/ids/pathLevelEnum.ts';
import * as Terrain from '../../sim/ids/terrainIdEnum.ts';
import {blankMap, recomputeBlocked, type GameMap} from '../../sim/map.ts';
import {gaitSpeed, KIND, WILD_KINDS} from './kinds.ts';
import {
  countFor,
  MOST,
  open,
  walkable,
  Wildlife,
  type Walkers,
  type Wild,
} from './wander.ts';

const nobody: Walkers = {count: 0, x: () => 0, z: () => 0};

/** One person, who can be moved. */
function person(x: number, z: number): Walkers & {x0: number; z0: number} {
  const p = {
    x0: x,
    z0: z,
    count: 1,
    x: () => p.x0,
    z: () => p.z0,
  };
  return p;
}

/** Steps `seconds` in frames of `dt`, calling `each` after each. */
function run(
  w: Wildlife,
  seconds: number,
  who: Walkers,
  dt = 1 / 30,
  each: () => void = () => {},
): void {
  for (let t = 0; t < seconds; t += dt) {
    w.step(dt, who);
    each();
  }
}

/** A lake, a trail, a hut and a wall of rock on open meadow. */
function meadow(play = 60): GameMap {
  const map = blankMap(play);
  const at = (x: number, y: number): number => y * map.size + x;
  const lo = (map.size - play) / 2;
  for (let y = lo + 10; y < lo + 20; y++) {
    for (let x = lo + 10; x < lo + 22; x++)
      map.terrain[at(x, y)] = Terrain.water;
  }
  for (let x = lo; x < lo + play; x++) {
    map.pathLevel[at(x, lo + 40)] = PathLevel.trail;
  }
  for (let y = lo + 30; y < lo + 33; y++) {
    for (let x = lo + 30; x < lo + 33; x++) map.buildingAt[at(x, y)] = 1;
  }
  for (let y = lo; y < lo + play; y++) map.node[at(lo + 48, y)] = Node.rock;
  recomputeBlocked(map);
  return map;
}

const tileOf = (a: Wild): [number, number] => [
  Math.floor(a.x),
  Math.floor(a.z),
];

describe('how many, and where', () => {
  it('puts none where there is no room, and never more than the most', () => {
    expect(new Wildlife(blankMap(6)).animals).toHaveLength(0);
    const sea = blankMap(60);
    sea.terrain.fill(Terrain.water);
    recomputeBlocked(sea);
    expect(new Wildlife(sea).animals).toHaveLength(0);
    expect(new Wildlife(blankMap(300)).animals).toHaveLength(MOST);
    expect(countFor(1e9)).toBe(MOST);
  });

  it('grows with the open ground', () => {
    const small = new Wildlife(blankMap(40)).animals.length;
    const larger = new Wildlife(blankMap(90)).animals.length;
    expect(small).toBeGreaterThan(2);
    expect(larger).toBeGreaterThan(small);
  });

  it('starts on open ground: off trails, buildings and the water, and out of the rock', () => {
    for (const play of [60, 80]) {
      const map = meadow(play);
      const w = new Wildlife(map);
      expect(w.animals.length).toBeGreaterThan(0);
      for (const a of w.animals) {
        const [x, y] = tileOf(a);
        expect(open(map, x, y)).toBe(true);
        expect(map.blocked[y * map.size + x]).toBe(0);
      }
    }
  });

  it('is the same for a map each time, and another for another seed', () => {
    const map = meadow();
    const places = (w: Wildlife) => w.animals.map(a => [a.kind, a.x, a.z]);
    expect(places(new Wildlife(map, 5))).toEqual(places(new Wildlife(map, 5)));
    expect(places(new Wildlife(map, 5))).not.toEqual(
      places(new Wildlife(map, 6)),
    );
    expect(places(new Wildlife(map))).toEqual(places(new Wildlife(map)));
  });

  it('keeps deer in groups and foxes alone', () => {
    const w = new Wildlife(blankMap(300), 3);
    const kinds = new Set(w.animals.map(a => a.kind));
    expect(kinds).toEqual(new Set(WILD_KINDS));
    for (const fox of w.animals.filter(a => a.kind === 'fox')) {
      const near = w.animals.filter(
        a => a !== fox && Math.hypot(a.x - fox.x, a.z - fox.z) < 3,
      );
      expect(near).toHaveLength(0);
    }
    for (const stag of w.animals.filter(a => a.kind === 'stag')) {
      const near = w.animals.filter(
        a => a.kind === 'deer' && Math.hypot(a.x - stag.x, a.z - stag.z) < 3,
      );
      expect(near.length).toBeGreaterThan(0);
    }
  });
});

describe('living on the map', () => {
  it('never leaves walkable ground, and goes about the meadow, over ten minutes', () => {
    const map = meadow();
    const w = new Wildlife(map, 11);
    const start = w.animals.map(a => [a.x, a.z]);
    // Somebody wanders about, now and then near them.
    const who = person(30, 30);
    let off = 0;
    let t = 0;
    run(w, 600, who, 1 / 20, () => {
      t += 1 / 20;
      who.x0 = 30 + 25 * Math.sin(t * 0.05);
      who.z0 = 30 + 25 * Math.cos(t * 0.031);
      for (const a of w.animals) {
        const [x, y] = tileOf(a);
        if (!walkable(map, x, y)) off++;
      }
    });
    expect(off).toBe(0);
    const moved = w.animals.filter(
      (a, i) => Math.hypot(a.x - start[i]![0]!, a.z - start[i]![1]!) > 2,
    );
    expect(moved.length).toBeGreaterThan(0);
  });

  it('grazes and stands far more than it walks', () => {
    const w = new Wildlife(meadow(), 4);
    const poses: Record<string, number> = {};
    run(w, 300, nobody, 1 / 10, () => {
      for (const a of w.animals) poses[a.pose] = (poses[a.pose] ?? 0) + 1;
    });
    expect(poses['graze']).toBeGreaterThan(0);
    expect(poses['stand']).toBeGreaterThan(0);
    expect(poses['walk']).toBeGreaterThan(0);
    expect(poses['run']).toBeUndefined();
    expect(poses['walk']!).toBeLessThan(poses['graze']! + poses['stand']!);
  });

  it('faces the way it goes', () => {
    const w = new Wildlife(meadow(), 8);
    const before = w.animals.map(a => [a.x, a.z]);
    let checked = 0;
    for (let t = 0; t < 400; t++) {
      w.step(1 / 10, nobody);
      w.animals.forEach((a, i) => {
        const dx = a.x - before[i]![0]!;
        const dz = a.z - before[i]![1]!;
        before[i] = [a.x, a.z];
        if (Math.hypot(dx, dz) < 0.02) return;
        checked++;
        const turn = Math.atan2(dx, dz) - a.yaw;
        expect(
          Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))),
        ).toBeLessThan(0.5);
      });
    }
    expect(checked).toBeGreaterThan(50);
  });
});

describe('time', () => {
  it('moves no further in a frame than the legs go in it, however long the frame', () => {
    const top = Math.max(...WILD_KINDS.map(k => gaitSpeed(k, 'run')));
    for (const dt of [1 / 240, 1 / 60, 1 / 30, 0.1, 0.25, 1, 60]) {
      const map = meadow();
      const w = new Wildlife(map, 2);
      const who = person(0, 0);
      const first = w.animals[0]!;
      who.x0 = first.x - 2;
      who.z0 = first.z;
      let worst = 0;
      for (let i = 0; i < 40; i++) {
        const before = w.animals.map(a => [a.x, a.z]);
        w.step(dt, who);
        w.animals.forEach((a, k) => {
          worst = Math.max(
            worst,
            Math.hypot(a.x - before[k]![0]!, a.z - before[k]![1]!),
          );
        });
      }
      // No faster than a gallop, over at most a quarter of a second.
      expect(worst).toBeLessThanOrEqual(top * Math.min(dt, 0.25) * 1.001);
    }
  });

  it('is the same wherever the time is cut, to within a step', () => {
    // One animal going at its pace ends in the same place in frames of 1/60
    // and of 1/15, give or take a step: it is a clock, not a counter.
    const make = () => {
      const w = new Wildlife(blankMap(40), 9);
      const who = person(0, 0);
      const a = w.animals[0]!;
      who.x0 = a.x - 2.5;
      who.z0 = a.z;
      return {w, who, a};
    };
    const fine = make();
    const coarse = make();
    run(fine.w, 1.5, fine.who, 1 / 60);
    run(coarse.w, 1.5, coarse.who, 1 / 15);
    expect(
      Math.hypot(fine.a.x - coarse.a.x, fine.a.z - coarse.a.z),
    ).toBeLessThan(0.5);
  });
});

describe('people', () => {
  /** A group, and a person put `gap` tiles from one of them. */
  function near(gap: number) {
    const map = blankMap(90);
    const w = new Wildlife(map, 21);
    const first = w.animals[0]!;
    const group = w.animals.filter(
      a => Math.hypot(a.x - first.x, a.z - first.z) < 4,
    );
    const who = person(first.x - gap, first.z);
    return {w, first, group, who, map};
  }

  it('bolt at a gallop, away, when a person comes within a few tiles', () => {
    const {w, first, group, who} = near(2);
    const gallop = gaitSpeed(first.kind, 'run');
    const before = Math.hypot(first.x - who.x0, first.z - who.z0);
    run(w, 1, who);
    expect(first.bolting).toBe(true);
    expect(first.pose).toBe('run');
    expect(first.speed).toBeLessThanOrEqual(gallop + 1e-9);
    expect(first.speed).toBeGreaterThan(gallop * 0.9);
    run(w, 1, who);
    expect(Math.hypot(first.x - who.x0, first.z - who.z0)).toBeGreaterThan(
      before + 2,
    );
    // Eastward, away from a person to the west of them.
    expect(first.x).toBeGreaterThan(who.x0 + 4);
    // The whole group, who saw it go.
    for (const a of group) expect(a.bolting).toBe(true);
  });

  it('are not troubled by one beyond where they startle, and are by one inside', () => {
    for (const kind of WILD_KINDS) {
      const w = new Wildlife(blankMap(300), 3);
      const that = w.animals.find(a => a.kind === kind)!;
      const others = w.animals.filter(
        a => a !== that && Math.hypot(a.x - that.x, a.z - that.z) < 10,
      );
      // On the far side of it from the rest of its group.
      let ax = 1;
      let az = 0;
      if (others.length > 0) {
        const mx = others.reduce((n, a) => n + a.x, 0) / others.length;
        const mz = others.reduce((n, a) => n + a.z, 0) / others.length;
        const d = Math.hypot(that.x - mx, that.z - mz) || 1;
        ax = (that.x - mx) / d;
        az = (that.z - mz) / d;
      }
      const at = (gap: number) => person(that.x + ax * gap, that.z + az * gap);
      run(w, 0.5, at(KIND[kind].startle + 0.4));
      expect(that.bolting).toBe(false);
      run(w, 0.5, at(KIND[kind].startle - 0.4));
      expect(that.bolting).toBe(true);
    }
  });

  it('are not troubled by one far off', () => {
    const far = near(30);
    run(far.w, 10, far.who);
    expect(far.group.every(a => !a.bolting)).toBe(true);
  });

  it('settle once the person has gone', () => {
    const {w, group, who} = near(2);
    run(w, 1, who);
    expect(group.every(a => a.bolting)).toBe(true);
    who.x0 = -1000;
    run(w, 20, who);
    for (const a of group) {
      expect(a.bolting).toBe(false);
      expect(['stand', 'graze', 'walk']).toContain(a.pose);
    }
    run(w, 10, who);
    expect(group.some(a => a.pose === 'graze' || a.pose === 'stand')).toBe(
      true,
    );
  });

  it('are not stopped dead by a person who stays near but is no nearer', () => {
    const {w, first, who} = near(2);
    run(w, 6, who);
    // Well out of the way, though the person has not moved.
    expect(Math.hypot(first.x - who.x0, first.z - who.z0)).toBeGreaterThan(5);
  });

  it('blend from one pose to the next', () => {
    const {w, first, who} = near(2);
    const seen: number[] = [];
    run(w, 1, who, 1 / 60, () => seen.push(first.fade));
    expect(Math.max(...seen)).toBeGreaterThan(0.5);
    expect(first.fade).toBe(0);
    expect(first.before).not.toBe('run');
  });

  it('stop at the water, and stand when cornered', () => {
    const map = meadow();
    const w = new Wildlife(map, 11);
    const a = w.animals[0]!;
    // A person on the far side from the lake drives it at the rock wall.
    const who = person(a.x - 2, a.z);
    run(w, 60, who);
    expect(walkable(map, ...tileOf(a))).toBe(true);
  });
});

describe('a map that changes', () => {
  it('gets them out from under a hut that goes up on them', () => {
    const map = blankMap(60);
    const w = new Wildlife(map, 13);
    const a = w.animals[0]!;
    const [tx, ty] = tileOf(a);
    for (let y = ty - 1; y <= ty + 1; y++) {
      for (let x = tx - 1; x <= tx + 1; x++) {
        map.buildingAt[y * map.size + x] = 5;
        map.blocked[y * map.size + x] = 1;
      }
    }
    run(w, 12, nobody);
    expect(map.buildingAt[tileOf(a)[1] * map.size + tileOf(a)[0]]).toBe(-1);
  });
});

describe('the gaits', () => {
  it('are a stroll and a gallop, in tiles a second, for each kind', () => {
    for (const kind of WILD_KINDS) {
      const walk = gaitSpeed(kind, 'walk');
      const gallop = gaitSpeed(kind, 'run');
      expect(walk).toBeGreaterThan(0.1);
      expect(walk).toBeLessThan(0.5);
      expect(gallop).toBeGreaterThan(walk * 3);
      expect(gallop).toBeLessThan(2.5);
    }
  });
});
