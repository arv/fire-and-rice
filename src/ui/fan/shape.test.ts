import {describe, expect, it} from 'vitest';
import {draw, headLayout, type Blade, type Scene} from './draw';
import {
  LOCKED_TIP,
  HUB,
  NECK,
  SEAL,
  sealInk,
  SWEEP,
  bladeSlots,
  catSlot,
  easeOpen,
  easeShut,
  fanScale,
  head,
  hit,
  near,
  reach,
  swapCurve,
  type Layout,
} from './shape';

const DEG = 180 / Math.PI;
/** A spot `r` out at angle `a`, as `hit` takes it. */
const spot = (r: number, a: number): [number, number] => [
  r * Math.sin(a / DEG),
  r * Math.cos(a / DEG),
];

describe('where the blades are', () => {
  it('five categories share the sweep', () => {
    expect(catSlot(0, 5).a0).toBe(0);
    expect(catSlot(4, 5).a1).toBe(SWEEP);
    expect(catSlot(2, 5).mid).toBe(45);
  });

  it('enough buildings fill the sweep in equal blades', () => {
    for (const n of [4, 5, 8]) {
      const slots = bladeSlots(n, 9);
      expect(slots[0]!.a0).toBeCloseTo(0);
      expect(slots[n - 1]!.a1).toBeCloseTo(SWEEP);
      for (const s of slots) expect(s.a1 - s.a0).toBeCloseTo(SWEEP / n);
    }
  });

  it('a few lie about their category, on the screen', () => {
    const two = bladeSlots(2, 45);
    expect((two[0]!.a0 + two[1]!.a1) / 2).toBeCloseTo(45);
    expect(two[0]!.a1 - two[0]!.a0).toBeCloseTo(SWEEP / 4);
    expect(bladeSlots(1, 9)[0]!.a0).toBe(0);
    expect(bladeSlots(1, 81)[0]!.a1).toBe(SWEEP);
  });
});

describe('a head', () => {
  const view = {w: 1400, h: 900};
  const slots = bladeSlots(5, 45);

  it('covers its blade and stays within the sweep', () => {
    for (const s of slots) {
      const h = head(s, 260, 120, view);
      expect(h.a0).toBeLessThanOrEqual(s.a0);
      expect(h.a1).toBeGreaterThanOrEqual(s.a1);
      expect(h.a0).toBeGreaterThanOrEqual(0);
      expect(h.a1).toBeLessThanOrEqual(SWEEP);
    }
  });

  it('takes its blade’s width when that is nearly its own', () => {
    // 18 degrees of blade, and words that need a little less.
    const h = head(slots[2]!, 260, 84, view);
    expect(h.half).toBeCloseTo(9);
    expect(h.a0).toBeCloseTo(slots[2]!.a0);
    expect(h.a1).toBeCloseTo(slots[2]!.a1);
  });

  it('slides along the tips to stay on a narrow screen', () => {
    // A phone held upright: no room to the right of the corner.
    const narrow = {w: 380, h: 830};
    const h = head(slots[4]!, 260, 120, narrow);
    const [x] = spot(h.end, h.mid + h.half);
    expect(x).toBeLessThanOrEqual(narrow.w);
    expect(h.mid).toBeLessThan(slots[4]!.a0);
  });
});

describe('what the pointer is on', () => {
  const blades = bladeSlots(4, 45);
  const base: Layout = {
    open: true,
    cats: [true, true, false, true, true],
    blades,
    locked: [false, false, true, false],
  };

  it('the seal, in the corner’s margin too', () => {
    expect(hit(-5, -5, base)).toEqual({kind: 'seal'});
    expect(hit(...spot(40, 45), {...base, open: false})).toEqual({
      kind: 'seal',
    });
  });

  it('nothing past the seal while the fan is shut', () => {
    expect(hit(...spot(120, 45), {...base, open: false})).toBeNull();
  });

  it('a category, unless the mission leaves it empty', () => {
    expect(hit(...spot(120, 10), base)).toEqual({kind: 'cat', index: 0});
    expect(hit(...spot(120, 80), base)).toEqual({kind: 'cat', index: 4});
    expect(hit(...spot(120, 45), base)).toBeNull();
  });

  it('a blade, a locked one only as far as it reaches', () => {
    expect(hit(...spot(260, 30), base)).toEqual({kind: 'blade', index: 1});
    expect(hit(...spot(NECK - 1, 30), base)).toEqual({
      kind: 'blade',
      index: 1,
    });
    expect(hit(...spot(LOCKED_TIP, 55), base)).toEqual({
      kind: 'blade',
      index: 2,
    });
    expect(hit(...spot(NECK - 1, 55), base)).toBeNull();
  });

  it('a category across the buildings’ ground while they are folded away', () => {
    const folded = {...base, blades: [], locked: [], bare: true};
    expect(hit(...spot(260, 30), folded)).toEqual({kind: 'cat', index: 1});
    expect(hit(...spot(NECK - 1, 80), folded)).toEqual({
      kind: 'cat',
      index: 4,
    });
    expect(hit(...spot(NECK + 1, 80), folded)).toBeNull();
    expect(hit(...spot(260, 45), folded)).toBeNull();
  });

  it('only the ring while one category’s buildings make way for another’s', () => {
    const swap = {...base, blades: [], locked: []};
    expect(hit(...spot(120, 10), swap)).toEqual({kind: 'cat', index: 0});
    expect(hit(...spot(260, 30), swap)).toBeNull();
  });

  it('the lit blade’s head, and no neighbour’s ground under it', () => {
    const h = head(blades[1]!, 260, 160, {w: 1400, h: 900});
    const lit = {...base, lit: {index: 1, head: h}};
    expect(hit(...spot(NECK + 100, 30), base)).toBeNull();
    expect(hit(...spot(NECK + 100, 30), lit)).toEqual({
      kind: 'blade',
      index: 1,
    });
    // The head is wider than its blade, but the neighbours keep theirs.
    expect(h.a0).toBeLessThan(blades[1]!.a0);
    expect(hit(...spot(260, blades[1]!.a0 - 1), lit)).toEqual({
      kind: 'blade',
      index: 0,
    });
  });
});

describe('what takes the pointer from the map', () => {
  const few: Layout = {
    open: true,
    cats: [true, true, true, true, true],
    blades: bladeSlots(2, 45),
    locked: [false, true],
  };
  const pieces = (l: Layout): string[] => reach(l).split('M').slice(1);

  it('takes the seal’s whole disc, under a notch too', () => {
    const [seal] = pieces({...few, open: false});
    expect(seal).toContain(`A64 64 0 1 1 ${-HUB} `);
    expect(hit(-50, -30, {...few, open: false})).toEqual({kind: 'seal'});
  });

  it('is the seal alone while the fan is shut, whatever was left open', () => {
    expect(pieces({...few, open: false})).toHaveLength(1);
    const h = head(few.blades[0]!, 260, 160, {w: 1400, h: 900});
    expect(
      pieces({...few, open: false, lit: {index: 0, head: h}}),
    ).toHaveLength(1);
  });

  it('is the ring out to the tips while the buildings are folded away', () => {
    const [ring, ...rest] = pieces({
      ...few,
      blades: [],
      locked: [],
      bare: true,
    });
    expect(ring).toContain(`A${NECK} `);
    expect(rest).toHaveLength(0);
    // Not while another category's are on their way.
    const [swap] = pieces({...few, blades: [], locked: []});
    expect(swap).not.toContain(`A${NECK} `);
  });

  it('is the ring and each blade, not the whole corner', () => {
    const [ring, free, locked] = pieces(few);
    // No piece but a blade's own reaches the tips.
    expect(ring).not.toContain(`A${NECK} `);
    expect(free).toContain(`A${NECK} `);
    expect(locked).toContain(`A${LOCKED_TIP + 6} `);
    expect(pieces(few)).toHaveLength(3);
  });
});

describe('a head out', () => {
  it('takes the pointer only from where it answers', () => {
    const blades = bladeSlots(2, 45);
    const h = head(blades[0]!, 300, 120, {w: 1600, h: 1000});
    const l: Layout = {
      open: true,
      cats: [true, true, true, true, true],
      blades,
      locked: [false, false],
      lit: {index: 0, head: h},
    };
    const piece = reach(l).split('M').at(-1)!;
    // A band from the tips out, not a slice from the hub.
    expect(piece.startsWith('0 0')).toBe(false);
    expect(piece).toContain(`A${LOCKED_TIP} `);
    expect(piece).toContain(`A${h.end} `);
  });
});

describe('the seal’s ink', () => {
  it('is in the middle of what shows of the seal', () => {
    // The bare corner: up and to the right of the hub.
    expect(sealInk(HUB, HUB)).toEqual([18, -19.5]);
    // Room for the whole disc beside it, as under a notch, but not under it.
    expect(sealInk(SEAL + 10, HUB)).toEqual([0, -19.5]);
    expect(sealInk(SEAL, SEAL)).toEqual([0, 0]);
  });
});

describe('the motion', () => {
  it('arrives, and in the time it says', () => {
    let v = 0;
    let steps = 0;
    while (v !== 1 && steps < 100) {
      v = near(v, 1, 10, 100);
      steps++;
    }
    expect(steps).toBe(10);
    expect(near(1, 0, 1000, 100)).toBe(0);
  });

  it('a change of mind keeps what is drawn', () => {
    for (const p of [0.1, 0.5, 0.9]) {
      expect(easeShut(swapCurve(p, true))).toBeCloseTo(easeOpen(p));
      expect(easeOpen(swapCurve(p, false))).toBeCloseTo(easeShut(p));
    }
  });

  it('the fan is whole where there is room and smaller where not', () => {
    expect(fanScale(1440, 900)).toBe(1);
    expect(fanScale(844, 390)).toBe(0.8);
    expect(fanScale(320, 700)).toBeLessThan(1);
  });
});

describe('the drawing', () => {
  const blade: Blade = {
    name: 'Smithy',
    key: 'S',
    chord: 'B M S',
    lock: null,
    cost: [[['M0 0h4'], 3]],
    words: ['Forges tools and arms from pig iron.'],
    site: 'Flat or sloped · 2×2',
  };
  const cats = [0, 1, 2, 3, 4].map(k => ({
    icon: ['M0 0h4'],
    blades: k === 1 ? [blade, blade, blade, blade] : [],
  }));
  const view = {w: 1400, h: 900};
  const scene = (keys: boolean): Scene => ({
    cats,
    chosen: 1,
    shown: 1,
    overCat: -1,
    over: 0,
    open: 1,
    closing: false,
    unfolded: 1,
    folding: false,
    catLit: [0, 1, 0, 0, 0],
    lit: [1],
    grown: [1],
    glide: [0, 0, 0],
    thread: [0, 22.5],
    flash: false,
    focus: null,
    caps: false,
    keys,
    headOf: () => headLayout(blade, bladeSlots(4, 27)[0]!, null, keys, view),
    lockIcon: ['M0 0h4'],
    sealIcon: ['M0 0h4'],
    sealInk: [0, 0],
  });

  it('spells the chord and marks the key', () => {
    const svg = draw(scene(true));
    expect(svg).toContain('>B M S<');
    expect(svg).toContain('<tspan');
  });

  it('does not speak of keys where there is no keyboard', () => {
    const svg = draw(scene(false));
    expect(svg).not.toContain('B M S');
    expect(svg).not.toContain('<tspan');
  });

  it('that has slid aside is followed along its thread, and no lower', () => {
    // A narrow screen: the last blade's head is far up the tips from it.
    const blades = bladeSlots(8, 45);
    const h = head(blades[7]!, 230, 110, {w: 382, h: 836});
    expect(h.a1).toBeLessThan(blades[7]!.a0);
    const l: Layout = {
      open: true,
      cats: [true, true, true, true, true],
      blades,
      locked: blades.map(() => false),
      lit: {index: 7, head: h},
    };
    expect(hit(...spot(NECK + 7, 58), l)).toEqual({kind: 'blade', index: 7});
    // Under the thread the neighbours keep their blades, and past it the
    // map its ground.
    expect(hit(...spot(NECK - 1, 58), l)).toEqual({kind: 'blade', index: 5});
    expect(hit(...spot(NECK + 20, 58), l)).toBeNull();
    expect(hit(...spot(NECK + 7, 58), {...l, lit: undefined})).toBeNull();
    expect(reach(l).split('M').at(-1)).toContain(`A${NECK} `);
    // A head on its own blade has no thread.
    const on = head(blades[3]!, 230, 110, {w: 1600, h: 1000});
    expect(
      reach({...l, lit: {index: 3, head: on}})
        .split('M')
        .at(-1),
    ).toContain(`A${LOCKED_TIP} `);
  });
});
