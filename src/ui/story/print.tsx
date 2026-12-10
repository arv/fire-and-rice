/**
 * The print shop behind the story's pictures (StoryArt.tsx, plates.tsx): the
 * colours, the sheet a picture is printed on, and the things the pictures
 * are made of. Hills, mountains, bare trees and grass are grown from a seed
 * instead of drawn point by point, so that no two are alike and every one
 * is the same each time the page is drawn.
 */
import {For, Show, type JSX} from 'solid-js';

export type Pt = readonly [number, number];

/** A plate's size, in its own units. */
export const W = 480;
export const H = 270;

/** The printers' colours: indigo and Prussian blue, safflower red, ochre,
 * the greens mixed from the blue and the ochre, greys, and shell white. */
export const INK = {
  paper: '#efe3c8',
  key: '#1b1920',
  sumi: '#2a2830',
  ai: '#1f4b7c',
  aiDeep: '#11254a',
  aiMid: '#3a6a96',
  aiPale: '#8db2c6',
  sora: '#c6d9d5',
  beni: '#c23f2a',
  beniDeep: '#8f2a1e',
  momo: '#eab49b',
  kaki: '#e0702c',
  ki: '#dba83e',
  kiPale: '#efd995',
  kome: '#f3d77a',
  midori: '#5b8562',
  matsu: '#1f463e',
  matsuDeep: '#143029',
  waka: '#aabf84',
  nezu: '#85837c',
  nezuPale: '#cdc7b6',
  nezuDeep: '#4c4f56',
  cha: '#76492f',
  chaDeep: '#472a1d',
  wara: '#c9a05a',
  waraDeep: '#a07b42',
  gofun: '#f8f3e5',
  hada: '#e3bd98',
} as const;

/** Numbers that look thrown, and are the same every time. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** A number as a path wants it: one decimal, no trailing zero. */
const n = (v: number): number => Math.round(v * 10) / 10;

function lattice(i: number, seed: number): number {
  let h = Math.imul(i ^ Math.imul(seed, 0x9e3779b1), 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function value(x: number, seed: number): number {
  const i = Math.floor(x);
  const t = x - i;
  const u = t * t * (3 - 2 * t);
  return lattice(i, seed) * (1 - u) + lattice(i + 1, seed) * u;
}

/** Smooth noise between -1 and 1: a few waves, each finer and fainter. */
export function fbm(x: number, seed: number, octaves = 3, gain = 0.5): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let freq = 1;
  for (let o = 0; o < octaves; o++) {
    sum += (value(x * freq, seed + o * 101) * 2 - 1) * amp;
    norm += amp;
    amp *= gain;
    freq *= 2.1;
  }
  return sum / norm;
}

/** The line of a hill from x0 to x1, wandering `amp` about `y`. */
export function ridge(
  x0: number,
  x1: number,
  y: number,
  amp: number,
  seed: number,
  o: {span?: number; step?: number; gain?: number; slope?: number} = {},
): Pt[] {
  const out: Pt[] = [];
  const step = o.step ?? 5;
  for (let x = x0; x <= x1 + 0.01; x += step) {
    out.push([
      x,
      y +
        (o.slope ?? 0) * (x - x0) -
        amp * fbm(x / (o.span ?? 90), seed, 3, o.gain ?? 0.5),
    ]);
  }
  return out;
}

export function poly(pts: readonly Pt[]): string {
  return pts.map(([x, y], i) => `${i ? 'L' : 'M'}${n(x)} ${n(y)}`).join('');
}

/** A line as ground: closed down to `floor`. */
export function land(pts: readonly Pt[], floor: number): string {
  return `${poly(pts)}L${n(pts[pts.length - 1]![0])} ${floor}L${n(pts[0]![0])} ${floor}Z`;
}

/** How high a line stands at x. */
export function heightAt(pts: readonly Pt[], x: number): number {
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]!;
    const [bx, by] = pts[i]!;
    if (x <= bx) return ay + ((by - ay) * (x - ax)) / (bx - ax || 1);
  }
  return pts[pts.length - 1]![1];
}

/** Trees as a far hill wears them: a row of small pointed dabs. */
export function dabs(
  pts: readonly Pt[],
  seed: number,
  o: {
    every?: number;
    size?: number;
    from?: number;
    to?: number;
    sink?: number;
  } = {},
): string {
  const r = rng(seed);
  let d = '';
  const end = o.to ?? pts[pts.length - 1]![0];
  for (
    let x = o.from ?? pts[0]![0];
    x < end;
    x += (o.every ?? 5) * (0.6 + r() * 0.8)
  ) {
    const s = (o.size ?? 4) * (0.7 + r() * 0.6);
    const y = heightAt(pts, x) + (o.sink ?? 1);
    d += `M${n(x - s * 0.55)} ${n(y)}Q${n(x - s * 0.5)} ${n(y - s * 0.9)} ${n(x)} ${n(y - s * 1.6)}Q${n(x + s * 0.5)} ${n(y - s * 0.9)} ${n(x + s * 0.55)} ${n(y)}Z`;
  }
  return d;
}

/** Short strokes thrown over a field: stubble, grass, the marks of a slope. */
export function ticks(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  count: number,
  seed: number,
  len = 3,
  lean = 0.3,
): string {
  const r = rng(seed);
  let d = '';
  for (let i = 0; i < count; i++) {
    const t = r();
    const x = x0 + (x1 - x0) * r();
    const y = y0 + (y1 - y0) * t * t;
    const l = len * (0.5 + t);
    d += `M${n(x)} ${n(y)}l${n((r() - 0.5) * 2 * lean * l)} ${n(-l)}`;
  }
  return d;
}

export interface Mountain {
  /** The whole of it, for its lit colour. */
  body: string;
  /** The face turned from the light. */
  shade: string;
  /** Its snow, or nothing. */
  cap: string;
  /** The line down its middle, where the two faces meet. */
  crest: string;
  /** The folds of its flanks. */
  creases: string;
}

/** A mountain: two flanks stepping up to a peak, steeper as they climb. */
export function mountain(
  peak: Pt,
  base: number,
  left: number,
  right: number,
  seed: number,
  o: {snow?: number; steps?: number; rough?: number} = {},
): Mountain {
  const r = rng(seed);
  const [px, py] = peak;
  const steps = o.steps ?? 8;
  const rough = o.rough ?? 1;
  const flank = (foot: number): Pt[] => {
    const out: Pt[] = [];
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      out.push([
        foot + (px - foot) * t + (i ? (r() - 0.5) * 6 * rough : 0),
        base - (base - py) * Math.pow(t, 1.4) - (i ? r() * 4 * rough : 0),
      ]);
    }
    return out;
  };
  const l = flank(left);
  const rt = flank(right).reverse();
  const outline: Pt[] = [...l, peak, ...rt];
  const lean = (r() - 0.5) * (right - left) * 0.16;
  const crest: Pt[] = [peak];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    crest.push([
      px +
        lean * t +
        (i % 2 ? 1 : -1) * (2 + r() * 4) * Math.min(rough, 1) * (0.4 + t),
      py + (base - py) * t,
    ]);
  }
  let cap = '';
  if (o.snow) {
    const line = py + (base - py) * o.snow;
    const top: Pt[] = [];
    for (let i = 1; i < outline.length; i++) {
      const [ax, ay] = outline[i - 1]!;
      const [bx, by] = outline[i]!;
      if (ay >= line !== by >= line) {
        const t = (line - ay) / (by - ay);
        top.push([ax + (bx - ax) * t, line]);
      }
      if (by < line) top.push([bx, by]);
    }
    const [xl] = top[0]!;
    const [xr] = top[top.length - 1]!;
    const teeth = Math.max(4, Math.round((xr - xl) / 6));
    for (let j = 1; j < teeth; j++) {
      top.push([
        xr + ((xl - xr) * j) / teeth + (r() - 0.5) * 2,
        line + (j % 2 ? 3 + r() * (base - py) * 0.09 : r() * 2),
      ]);
    }
    cap = `${poly(top)}Z`;
  }
  let creases = '';
  for (const side of [l, [...rt].reverse()]) {
    for (let i = 2; i < side.length; i++) {
      for (const t of [0, 0.5]) {
        const [ax, ay] = side[i - 1]!;
        const [bx, by] = side[i]!;
        const x = ax + (bx - ax) * t;
        const y = ay + (by - ay) * t;
        const reach = 0.2 + r() * 0.34;
        creases += `M${n(x)} ${n(y)}L${n(x + (px - x) * 0.2 + (r() - 0.5) * 5)} ${n(y + (base - y) * reach + 3)}`;
      }
    }
    const [tx, ty] = side[side.length - 1]!;
    creases += `M${n(tx)} ${n(ty)}L${n(tx + (px - tx) * 0.3)} ${n(ty + (base - ty) * 0.3)}`;
  }
  for (let i = 2; i < crest.length - 1; i += 2) {
    const [x, y] = crest[i]!;
    const side = i % 4 ? 1 : -1;
    creases += `M${n(x)} ${n(y)}L${n(x + side * (6 + r() * 10))} ${n(y + 10 + r() * 14)}`;
  }
  return {
    body: `${poly(outline)}Z`,
    shade: `${poly([peak, ...rt, ...crest.slice().reverse()])}Z`,
    cap,
    crest: poly(crest),
    creases,
  };
}

export interface Tree {
  /** Its wood, thickest first: the trunk, then each finer order of branch. */
  limbs: string[];
  /** What snow would lie along its branches. */
  snow: string;
  /** Where its twigs end. */
  tips: Pt[];
}

/** A bare tree, grown: each limb bends a little and forks into finer ones. */
export function tree(
  x: number,
  y: number,
  len: number,
  seed: number,
  o: {angle?: number; levels?: number; spread?: number} = {},
): Tree {
  const r = rng(seed);
  const levels = o.levels ?? 4;
  const limbs = Array.from({length: levels + 1}, () => '');
  const tips: Pt[] = [];
  let snow = '';
  const up = -Math.PI / 2;
  const grow = (
    ax: number,
    ay: number,
    a: number,
    l: number,
    lv: number,
  ): void => {
    const ex = ax + Math.cos(a) * l;
    const ey = ay + Math.sin(a) * l;
    const k = (r() - 0.5) * 0.4 * l;
    const mx = (ax + ex) / 2 - Math.sin(a) * k;
    const my = (ay + ey) / 2 + Math.cos(a) * k;
    limbs[lv] += `M${n(ax)} ${n(ay)}Q${n(mx)} ${n(my)} ${n(ex)} ${n(ey)}`;
    if (lv > 0 && Math.abs(Math.cos(a)) > 0.3) {
      const lift = 0.9 + (levels - lv) * 0.45;
      snow += `M${n(ax)} ${n(ay - lift)}Q${n(mx)} ${n(my - lift)} ${n(ex)} ${n(ey - lift)}`;
    }
    if (lv === levels) {
      tips.push([ex, ey]);
      return;
    }
    const kids = lv === 0 || r() < 0.4 ? 3 : 2;
    const spread = o.spread ?? 0.62;
    for (let i = 0; i < kids; i++) {
      const off = (i / (kids - 1) - 0.5) * 2 * spread + (r() - 0.5) * 0.3;
      grow(ex, ey, (a + off) * 0.9 + up * 0.1, l * (0.6 + r() * 0.22), lv + 1);
    }
    if (lv > 0 && r() < 0.5) {
      const side = r() < 0.5 ? -1 : 1;
      grow(
        mx,
        my,
        a + side * (0.5 + r() * 0.4),
        l * 0.5,
        Math.min(levels, lv + 2),
      );
    }
  };
  grow(x, y, o.angle ?? up, len, 0);
  return {limbs, snow, tips};
}

export function BareTree(props: {
  tree: Tree;
  width: number;
  stroke?: string;
  snow?: boolean;
}): JSX.Element {
  return (
    <g
      fill="none"
      stroke-linecap="round"
      stroke-linejoin="round"
      stroke={props.stroke ?? INK.key}
    >
      <For each={props.tree.limbs}>
        {(d, i) => <path d={d} stroke-width={n(props.width * 0.6 ** i())} />}
      </For>
      <Show when={props.snow}>
        <path
          d={props.tree.snow}
          stroke={INK.gofun}
          stroke-width={n(props.width * 0.36)}
        />
      </Show>
    </g>
  );
}

/** Blades of long grass standing on a line, and where each one ends. */
export function blades(
  x0: number,
  x1: number,
  y: number,
  count: number,
  h: number,
  seed: number,
  lean = 0,
): {d: string; tips: {x: number; y: number; side: number}[]} {
  const r = rng(seed);
  let d = '';
  const tips: {x: number; y: number; side: number}[] = [];
  for (let i = 0; i < count; i++) {
    const x = x0 + (x1 - x0) * r();
    const hh = h * (0.5 + r() * 0.6);
    const l = lean + (r() - 0.5) * 0.9;
    const tx = x + l * hh * 0.6;
    const ty = y - hh;
    d += `M${n(x)} ${n(y)}Q${n(x + l * hh * 0.04)} ${n(y - hh * 0.78)} ${n(tx)} ${n(ty)}`;
    tips.push({x: tx, y: ty, side: l < 0 ? -1 : 1});
  }
  return {d, tips};
}

/** The plumes of pampas stalks, each a spray of hairs from the tip: a line
 * to be stroked. */
export function plumes(
  tips: readonly {x: number; y: number; side: number}[],
  size = 1,
): string {
  let d = '';
  for (const t of tips) {
    const s = t.side * size;
    for (let j = 0; j < 6; j++) {
      d += `M${n(t.x)} ${n(t.y)}q${n(s * (5 + j))} ${n(size * (-6 + j * 2))} ${n(s * (17 + j * 1.4))} ${n(size * (-5 + j * 4))}`;
    }
  }
  return d;
}

/** Points that look thrown. */
export function scatter(
  count: number,
  width: number,
  height: number,
  seed: number,
): {x: number; y: number; r: number}[] {
  const next = rng(seed);
  return Array.from({length: count}, () => ({
    x: next() * width,
    y: next() * height,
    r: next(),
  }));
}

/** Snow falling or stars out. */
export function Flecks(props: {
  n: number;
  height: number;
  seed: number;
  fill?: string;
  size?: number;
  opacity?: number;
}): JSX.Element {
  return (
    <g fill={props.fill ?? INK.gofun} opacity={props.opacity ?? 1}>
      <For each={scatter(props.n, W, props.height, props.seed)}>
        {d => (
          <circle
            cx={n(d.x)}
            cy={n(d.y)}
            r={n((props.size ?? 1) * (0.5 + d.r * d.r * 1.6))}
          />
        )}
      </For>
    </g>
  );
}

/** A colour rubbed from one tone to another down the sheet. */
export function Fade(props: {
  id: string;
  y0: number;
  y1: number;
  stops: readonly (readonly [number, string])[];
}): JSX.Element {
  return (
    <linearGradient
      id={props.id}
      gradientUnits="userSpaceOnUse"
      x1="0"
      y1={props.y0}
      x2="0"
      y2={props.y1}
    >
      <For each={props.stops}>
        {([at, colour]) => <stop offset={at} stop-color={colour} />}
      </For>
    </linearGradient>
  );
}

/** A strip of cloud or mist: flat above and below, fading at both ends. */
export function Band(props: {
  x: number;
  y: number;
  w: number;
  h?: number;
  fill: string;
  opacity?: number;
}): JSX.Element {
  return (
    <rect
      x={props.x}
      y={props.y}
      width={props.w}
      height={props.h ?? 5}
      fill={props.fill}
      opacity={props.opacity ?? 1}
      mask="url(#uk-ends)"
    />
  );
}

/**
 * What every picture is printed with, by id: the knife's unsteadiness in a
 * cut line, the paper's tooth, the plank's grain, the unevenness of a rubbed
 * colour, the fades a printer wipes into a block, and the sea's wave.
 * Written into each picture: the same ids with the same meaning everywhere.
 */
export function Kit(): JSX.Element {
  return (
    <defs>
      <filter id="uk-cut" x="-2%" y="-2%" width="104%" height="104%">
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.06"
          numOctaves="2"
          seed="11"
        />
        <feDisplacementMap in="SourceGraphic" scale="1" />
      </filter>
      <filter id="uk-tooth" x="0" y="0" width="100%" height="100%">
        <feTurbulence
          type="fractalNoise"
          baseFrequency="1.3"
          numOctaves="2"
          seed="5"
        />
        <feColorMatrix
          type="matrix"
          values="0 0 0 0 0.36  0 0 0 0 0.27  0 0 0 0 0.16  0.8 0 0 0 -0.33"
        />
      </filter>
      <filter id="uk-grain" x="0" y="0" width="100%" height="100%">
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.004 0.36"
          numOctaves="2"
          seed="23"
        />
        <feColorMatrix
          type="matrix"
          values="0 0 0 0 0.95  0 0 0 0 0.9  0 0 0 0 0.76  1.5 0 0 0 -0.8"
        />
      </filter>
      <filter id="uk-mottle" x="0" y="0" width="100%" height="100%">
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.018 0.03"
          numOctaves="3"
          seed="9"
        />
        <feColorMatrix
          type="matrix"
          values="0 0 0 0 0.97  0 0 0 0 0.93  0 0 0 0 0.82  1.7 0 0 0 -0.86"
        />
      </filter>
      <linearGradient id="uk-g-sink" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#fff" />
        <stop offset="0.3" stop-color="#fff" />
        <stop offset="1" stop-color="#fff" stop-opacity="0.12" />
      </linearGradient>
      <linearGradient id="uk-g-rise" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#fff" stop-opacity="0" />
        <stop offset="1" stop-color="#fff" />
      </linearGradient>
      <linearGradient id="uk-g-ends" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#fff" stop-opacity="0" />
        <stop offset="0.25" stop-color="#fff" />
        <stop offset="0.7" stop-color="#fff" />
        <stop offset="1" stop-color="#fff" stop-opacity="0" />
      </linearGradient>
      {/* Thins a shape toward its foot, as a hill goes into mist. */}
      <mask id="uk-sink" maskContentUnits="objectBoundingBox">
        <rect
          x="-0.1"
          y="-0.1"
          width="1.2"
          height="1.2"
          fill="url(#uk-g-sink)"
        />
      </mask>
      {/* Thins a shape toward its top. */}
      <mask id="uk-rise" maskContentUnits="objectBoundingBox">
        <rect
          x="-0.1"
          y="-0.1"
          width="1.2"
          height="1.2"
          fill="url(#uk-g-rise)"
        />
      </mask>
      <mask id="uk-ends" maskContentUnits="objectBoundingBox">
        <rect
          x="-0.1"
          y="-0.1"
          width="1.2"
          height="1.2"
          fill="url(#uk-g-ends)"
        />
      </mask>
      {/* Waves as a fish's scales: each row covers the one behind it. */}
      <pattern
        id="uk-waves"
        width="16"
        height="8"
        patternUnits="userSpaceOnUse"
      >
        <rect width="16" height="8" fill="#356591" />
        <For
          each={[
            [8, 0],
            [0, 4],
            [16, 4],
            [8, 8],
          ]}
        >
          {([cx, cy]) => (
            <g fill="#356591" stroke="#a9c7cf" stroke-width="0.55">
              <circle cx={cx} cy={cy} r="8" />
              <circle cx={cx} cy={cy} r="5.4" />
              <circle cx={cx} cy={cy} r="2.8" />
            </g>
          )}
        </For>
      </pattern>
    </defs>
  );
}

/** The sheet a picture is printed on: the picture inside its border line,
 * the grain and the rub over the colour, and the paper's tooth over all. */
export function Print(props: {
  class: string;
  width: number;
  height: number;
  children: JSX.Element;
  over?: JSX.Element;
}): JSX.Element {
  const clip = `uk-clip-${props.width}`;
  return (
    <svg
      class={props.class}
      viewBox={`0 0 ${props.width} ${props.height}`}
      aria-hidden="true"
    >
      <Kit />
      <clipPath id={clip}>
        <rect x="5" y="5" width={props.width - 10} height={props.height - 10} />
      </clipPath>
      <rect class="paper" width={props.width} height={props.height} />
      <g clip-path={`url(#${clip})`}>
        <g filter="url(#uk-cut)">{props.children}</g>
        <rect
          class="mottle"
          width={props.width}
          height={props.height}
          filter="url(#uk-mottle)"
        />
        <rect
          class="grain"
          width={props.width}
          height={props.height}
          filter="url(#uk-grain)"
        />
      </g>
      <rect
        class="border"
        x="5"
        y="5"
        width={props.width - 10}
        height={props.height - 10}
      />
      {props.over}
      <rect
        class="tooth"
        width={props.width}
        height={props.height}
        filter="url(#uk-tooth)"
      />
    </svg>
  );
}

/** A slip a title is cut in, read downward. */
export function Slip(props: {
  x: number;
  y: number;
  text: string;
  fill: string;
  ink: string;
}): JSX.Element {
  const marks = (): string[] => Array.from(props.text);
  const height = (): number => marks().length * 15 + 9;
  return (
    <g class="slip" transform={`translate(${props.x} ${props.y})`}>
      <rect
        width="21"
        height={height()}
        fill={props.fill}
        stroke={INK.key}
        stroke-width="1"
      />
      <rect
        x="2.2"
        y="2.2"
        width="16.6"
        height={height() - 4.4}
        fill="none"
        stroke={props.ink}
        stroke-width="0.5"
        opacity="0.7"
      />
      <For each={marks()}>
        {(mark, i) => (
          <text
            lang="ja"
            x="10.5"
            y={16.5 + i() * 15}
            text-anchor="middle"
            fill={props.ink}
          >
            {mark}
          </text>
        )}
      </For>
    </g>
  );
}

/** The red seal of whoever cut it. */
export function Seal(props: {x: number; y: number; mark: string}): JSX.Element {
  return (
    <g class="seal" transform={`translate(${props.x} ${props.y})`}>
      <rect x="-8.5" y="-8.5" width="17" height="17" rx="2.5" />
      <text lang="ja" y="5" text-anchor="middle">
        {props.mark}
      </text>
    </g>
  );
}

/** A crow standing, beak to the right, its feet at (x, y): about 100 by 58. */
export function Crow(props: {
  x: number;
  y: number;
  s?: number;
  flip?: boolean;
}): JSX.Element {
  const s = (): number => props.s ?? 1;
  return (
    <g
      transform={`translate(${props.x} ${props.y}) scale(${props.flip ? -s() : s()} ${s()}) translate(-54 -64)`}
    >
      <path
        fill="none"
        stroke="#121018"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        d="M50 54v9m-6 2.5 6-2.5 6 2.5M60 52v11m-6 2.5 6-2.5 6 2.5"
      />
      <path
        fill="#121018"
        stroke="#121018"
        stroke-width="0.8"
        stroke-linejoin="round"
        d="M100 26C96 19 91 15.5 85 15.5C82.5 9.5 75 6.5 68 8.5C61 10.5 55 17 49 22C38 28 24 37 10 47L-4 57L0 61L22 54C30 57 40 58 48 56C60 54 72 48 78 38L76 44 81 36 80 41 85 31C90 30.5 96 28.5 100 26Z"
      />
      <path
        fill="none"
        stroke="#4b5f86"
        stroke-width="1.1"
        stroke-linecap="round"
        d="M45 29C52 37 61 41 72 39M38 33C45 41 54 45 64 45M31 38C37 45 45 49 54 50M24 43C30 49 37 52 45 53M10 50 28 43M4 56l24-9M-1 58.5l20-5M86 22.5l11 2.8M60 20c4 4 9 6 14 6"
      />
      <circle cx="78" cy="16.5" r="1.9" fill={INK.kiPale} />
      <circle cx="78.4" cy="16.5" r="0.8" fill="#121018" />
    </g>
  );
}

/** Wild geese going over, far off: a skein of small bent strokes. */
export function Geese(props: {
  x: number;
  y: number;
  count: number;
  s?: number;
}): JSX.Element {
  const s = props.s ?? 1;
  let d = '';
  for (let i = 0; i < props.count; i++) {
    const side = i % 2 ? 1 : -0.7;
    const back = Math.ceil(i / 2);
    const x = props.x - back * 13 * s;
    const y = props.y + back * 8 * s * side;
    d += `M${n(x - 5 * s)} ${n(y + 3 * s)}Q${n(x - 2 * s)} ${n(y - 1.5 * s)} ${n(x)} ${n(y + 1.5 * s)}Q${n(x + 2 * s)} ${n(y - 2 * s)} ${n(x + 6 * s)} ${n(y + 1 * s)}`;
  }
  return (
    <path
      d={d}
      fill="none"
      stroke={INK.key}
      stroke-width={n(1.2 * s)}
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  );
}

/** How a figure is placed: feet at (x, y), facing right unless flipped. */
interface Stand {
  x: number;
  y: number;
  s?: number;
  flip?: boolean;
}

const stand = (p: Stand): string => {
  const s = p.s ?? 1;
  return `translate(${n(p.x)} ${n(p.y)}) scale(${p.flip ? -s : s} ${s})`;
};

/** Somebody on the road in a sedge hat, about 40 tall. */
export function Traveller(
  props: Stand & {
    robe?: string;
    hat?: string;
    legs?: string;
    cape?: boolean;
    pack?: boolean;
    staff?: boolean;
    spear?: boolean;
    pole?: boolean;
    snow?: boolean;
  },
): JSX.Element {
  return (
    <g transform={stand(props)}>
      <Show when={props.spear}>
        <path class="kl" d="M7 1 10.5-47" />
        <path class="k" fill={INK.gofun} d="M10.5-47l-1.2-7.5 2.8 7z" />
      </Show>
      <Show when={props.staff}>
        <path class="kl" d="M9 0 7-31" />
      </Show>
      <path
        class="k"
        fill={props.legs ?? INK.aiDeep}
        d="M-3.5-12-6.5-1.5-8.5 0H-4L-.5-12zM0-12 4-1.5 3 0H8L6.5-1.5 3.5-12z"
      />
      <Show when={props.pack}>
        <path class="k" fill={INK.waraDeep} d="M-12.5-29h7v12h-7z" />
        <path class="kt" d="M-12.5-23h7M-9-29v12" />
      </Show>
      <Show
        when={props.cape}
        fallback={
          <path
            class="k"
            fill={props.robe ?? INK.ai}
            d="M-4.5-30C-7-23-7.5-17-6.5-11H5.5C6.5-17 5.5-24 3-30z"
          />
        }
      >
        <path
          class="k"
          fill={INK.wara}
          d="M-5-30.5-9.5-13l2.2-1.2 1 2.4 2-2.6 1.2 2.6 2-2.6 1.2 2.6 2-2.6 1.2 2.4 2.4-1.6L4-30.5z"
        />
        <path
          class="kt"
          d="M-4.5-27l-2 11M-1.5-28l-1 13M1.5-28v13M3.5-27l1 11"
        />
      </Show>
      <path
        class="k"
        fill={props.cape ? INK.wara : (props.robe ?? INK.ai)}
        d="M1-25.5 7.5-20 6.5-18 0-21.5z"
      />
      <Show when={props.pole}>
        <path class="kl" d="M-16-27.5 16-30" />
        <path class="k" fill={INK.kome} d="M-16-27.5l-3 11h6zM16-30l-3 11h6z" />
        <path class="kt" d="M-16-24v6M16-26.5v6" />
      </Show>
      <path class="k" fill={INK.hada} d="M-2-33.5h4.5v4h-4.5z" />
      <path
        class="k"
        fill={props.hat ?? INK.wara}
        d="M-10-32.5 0-40 10-32.5C4-31-4-31-10-32.5z"
      />
      <path class="kt" d="M0-40-4-31.6M0-40 4-31.6M0-40v8.7" />
      <Show when={props.snow}>
        <path
          fill={INK.gofun}
          d="M-7.5-34.6 0-40.5 7.5-34.6C3-36.4-3-36.4-7.5-34.6z"
        />
      </Show>
    </g>
  );
}

/** A foot soldier in a flat war hat, with a spear, and a banner if he
 * carries his lord's. About 40 tall without them. */
export function Soldier(
  props: Stand & {banner?: boolean; cloth?: string; armour?: string},
): JSX.Element {
  const armour = (): string => props.armour ?? INK.sumi;
  return (
    <g transform={stand(props)}>
      <Show when={props.banner}>
        <path class="kl" d="M-3-26v-36M-3-61.5h9" />
        <path
          class="k"
          fill={props.cloth ?? INK.beni}
          d="M-2.4-60.5h8.4v19h-8.4z"
        />
        <circle cx="1.8" cy="-54" r="2.1" fill={INK.gofun} />
      </Show>
      <path class="kl" d="M7 1 10.5-47" />
      <path class="k" fill={INK.gofun} d="M10.5-47l-1.2-7.5 2.8 7z" />
      <path
        class="k"
        fill={INK.aiDeep}
        d="M-3.5-12-6.5-1.5-8.5 0H-4L-.5-12zM0-12 4-1.5 3 0H8L6.5-1.5 3.5-12z"
      />
      <path class="k" fill={armour()} d="M-5-29.5-6.5-13H5.5L4.5-29.5z" />
      <path class="k" fill={armour()} d="M-7.5-14.5H6.5L8-8H-9z" />
      <path
        fill="none"
        stroke={INK.ki}
        stroke-width="0.6"
        d="M-6-24h11M-6.3-19.5h11.5M-5-14.5l-.8 6.5M-1.5-14.5l-.3 6.5M2-14.5l.4 6.5"
      />
      <path class="k" fill={INK.ai} d="M1-25.5 7.5-20 6.5-18 0-21.5z" />
      <path class="k" fill={INK.hada} d="M-2-33.5h4.5v4h-4.5z" />
      <path
        class="k"
        fill={INK.sumi}
        d="M-10-32.5 0-38 10-32.5C4-31.2-4-31.2-10-32.5z"
      />
      <circle cx="0" cy="-34.6" r="1.1" fill={INK.ki} />
    </g>
  );
}

/** Somebody bent to the rice with a sickle. */
export function Reaper(props: Stand & {robe?: string}): JSX.Element {
  return (
    <g transform={stand(props)}>
      <path
        class="k"
        fill={INK.aiDeep}
        d="M-6 0-4.5-12H-1L-2 0zM3 0 2-12H5.5L7 0z"
      />
      <path
        class="k"
        fill={props.robe ?? INK.ai}
        d="M-6.5-11C-8-20 0-25 10-23L11-17C5-17.5 2-15 2-11z"
      />
      <path class="k" fill={props.robe ?? INK.ai} d="M8-21 13-10 11-9 6-17z" />
      <path class="kl" d="M12-9.5q5-1 6-6" />
      <path class="k" fill={INK.kome} d="M13-6l7-3 1.5 3-7 3z" />
      <path
        class="k"
        fill={INK.wara}
        d="M3-25 15-31.5 19-19.5C14-20.5 8-22.5 3-25z"
      />
      <path class="kt" d="M15-31.5 10-22M15-31.5l-.5 11" />
    </g>
  );
}

/** What a building is painted in: by day, or under a moon. */
export interface Tone {
  thatch: string;
  shade: string;
  wall: string;
  wallShade: string;
  wood: string;
  paper: string;
  lit: string;
}

export const DAY: Tone = {
  thatch: INK.wara,
  shade: INK.waraDeep,
  wall: INK.gofun,
  wallShade: INK.nezuPale,
  wood: INK.cha,
  paper: INK.gofun,
  lit: INK.ki,
};

export const NIGHT: Tone = {
  thatch: '#8399a6',
  shade: '#4f6c86',
  wall: '#315073',
  wallShade: '#1e3759',
  wood: '#0f1f38',
  paper: '#56748f',
  lit: '#f4c95e',
};

/** A farmhouse under thatch, seen from a little to one side, its sill at
 * (x, y): about 76 wide and 50 tall. */
export function Minka(
  props: Stand & {snow?: boolean; lit?: boolean; tone?: Tone},
): JSX.Element {
  const t = (): Tone => props.tone ?? DAY;
  return (
    <g transform={stand(props)}>
      <path class="k" fill={t().wallShade} d="M26-17 40-21V-3L26 0z" />
      <path class="k" fill={t().wall} d="M-26-17H26V0H-26z" />
      <path class="k" fill={t().wood} d="M-11-14H2V0H-11z" />
      <path
        class="k"
        fill={props.lit ? t().lit : t().paper}
        d="M8-13H22V-4H8z"
      />
      <path class="kt" d="M15-13v9M8-8.5H22M-17-17V0M5-17V0M-26-8h9M33-19v17" />
      <path class="k" fill={t().shade} d="M20-44 30-17 44-22.5z" />
      <path
        class="k"
        fill={t().thatch}
        d="M-20-44H20L30-17C10-15.5-12-15.5-32-17z"
      />
      <path
        class="k"
        fill={t().shade}
        d="M-32-17C-12-15.5 10-15.5 30-17L44-22.5V-19.4L30-13.6C10-12.2-12-12.2-32-13.6z"
      />
      <path
        class="kt"
        d="M-14-43-22-19M-6-43-10-18M2-43 1-17.5M10-43 13-18M17-43 24-19M-18-32l-1.5 5M-2-36l-.5 6M8-34l1 6M27-36 37-21M-28-16.5v3M-20-16v3M-12-15.8v3M-4-15.6v3M4-15.6v3M12-15.8v3M20-16v3"
      />
      <path class="k" fill={t().wood} d="M-22-48H22V-43.5H-22z" />
      <path class="kl" d="M-15-50v8M-5-50v8M5-50v8M15-50v8" />
      <Show when={props.snow}>
        <path class="k" fill="#d9e2e4" d="M21-47.5 31-18.5 45-24z" />
        <path
          class="k"
          fill={INK.gofun}
          d="M-21-47.5C-10-53 10-53 21-47.5L31-18.5C10-17-12-17-33-18.5z"
        />
      </Show>
    </g>
  );
}

/** A storehouse on posts with its ladder, the posts' feet at (x, y):
 * about 62 wide and 70 tall. */
export function Granary(props: Stand & {tone?: Tone}): JSX.Element {
  const t = (): Tone => props.tone ?? DAY;
  return (
    <g transform={stand(props)}>
      <path
        fill="none"
        stroke={INK.key}
        stroke-width="2.4"
        stroke-linecap="round"
        d="M-17 0v-17M-6 0v-17M6 0v-17M17 0v-17"
      />
      <path class="kt" d="M-17-6 6-12M17-6-6-12" />
      <path class="k" fill={t().wood} d="M-24-21h48v4.4h-48z" />
      <path class="k" fill={t().wall} d="M-20-38h40v17h-40z" />
      <path class="k" fill={t().wood} d="M-5-35H5v14H-5z" />
      <path class="kt" d="M-13-38v17M13-38v17M-20-30h15M5-30h15" />
      <path
        class="k"
        fill={t().thatch}
        d="M-31-36C-24-46-17-56-11-62H11C17-56 24-46 31-36C20-39-20-39-31-36z"
      />
      <path
        class="k"
        fill={t().shade}
        d="M-31-36C-20-39 20-39 31-36L30-32.5C20-35.5-20-35.5-30-32.5z"
      />
      <path
        class="kt"
        d="M-20-40l6-17M-10-39l3-20M0-39v-21M10-39l-3-20M20-40l-6-17M-26-38l7-12M26-38l-7-12"
      />
      <path class="k" fill={t().wood} d="M-14-66h28v4.6h-28z" />
      <path class="kl" d="M-10-68v8M0-68v8M10-68v8" />
      <path
        class="kl"
        stroke-width="1.1"
        d="M23 0 13-21M30 0 20-21M25-5h7M22.5-10h7M20-15h7"
      />
    </g>
  );
}

/** Sheaves drying on a rail, the rail's foot at (x, y): about 30 wide. */
export function Rack(
  props: Stand & {sheaf?: string; line?: string},
): JSX.Element {
  return (
    <g transform={stand(props)} stroke={props.line ?? INK.key}>
      <path
        fill="none"
        stroke-width="1.1"
        stroke-linecap="round"
        d="M-15 0-13-11M15 0 13-11M-12 0-14-11M12 0 14-11M-16-10.5h32"
      />
      <path
        fill={props.sheaf ?? INK.kome}
        stroke-width="0.8"
        stroke-linejoin="round"
        d="M-12.5-10.5l-2 8.5h5.5l-1.5-8.5zM-6.5-10.5l-2 8.5h5.5l-1.5-8.5zM-.5-10.5l-2 8.5H3L1.5-10.5zM5.5-10.5l-2 8.5H9L7.5-10.5zM11-10.5 9.5-2H14l-1-8.5z"
      />
    </g>
  );
}

/** One flat pad of a pine's needles, scalloped along the top. */
export function Pad(props: {
  x: number;
  y: number;
  s: number;
  snow?: boolean;
  fill?: string;
}): JSX.Element {
  return (
    <g transform={`translate(${props.x} ${props.y}) scale(${props.s})`}>
      <path
        class="k"
        fill={props.fill ?? INK.matsu}
        d="M-17 0C-18.5-4-14-7.5-10.5-6C-9.5-10.5-4-12.5 0-10.5C4-12.5 9.5-10.5 10.5-6C14-7.5 18.5-4 17 0C9-1.8-9-1.8-17 0z"
      />
      <path
        fill="none"
        stroke={INK.waka}
        stroke-width="0.6"
        stroke-linecap="round"
        opacity="0.85"
        d="M-12-2.4l-2-3M-8-3l-1.4-4.4M-4-3.5l-.8-5M0-3.7v-5.3M4-3.5l.8-5M8-3l1.4-4.4M12-2.4l2-3"
      />
      <Show when={props.snow}>
        <path
          class="k"
          fill={INK.gofun}
          d="M-16.5-2.5C-17-7-13-9.5-10-8.5C-8.5-13-4-15 0-13C4-15 8.5-13 10-8.5C13-9.5 17-7 16.5-2.5C9-6.5-9-6.5-16.5-2.5z"
        />
      </Show>
    </g>
  );
}

/** A pine as the prints have it: a bent trunk under flat pads of needles.
 * Its foot is at (x, y); about 70 tall. */
export function Pine(props: Stand & {snow?: boolean}): JSX.Element {
  const pads: readonly (readonly [number, number, number])[] = [
    [-19, -30, 1],
    [22, -24, 0.74],
    [15, -40, 1.04],
    [-8, -51, 0.92],
    [17, -58, 0.76],
    [3, -68, 0.7],
  ];
  return (
    <g transform={stand(props)}>
      <path
        class="k"
        fill={INK.cha}
        d="M-4 0C-2-10-9-18-6-28C-3-38 6-44 3-56C2-60 3-64 4-67L7-66C7-62 7-58 8-54C10-42 1-36-1-28C-3-18 4-10 4 0z"
      />
      <path class="kt" d="M-2-6l3-4M-5-20l3-3M1-36l3-3M-3-14l2 2M3-48l2-3" />
      <path
        class="kl"
        d="M-6-27-17-30M-1-32l15-7M4-47l-10-4M6-52l10-5M1-20l19-4"
      />
      <For each={pads}>
        {([px, py, ps]) => <Pad x={px} y={py} s={ps} snow={props.snow} />}
      </For>
    </g>
  );
}

/** A cedar: boughs in tiers, each hanging over the one below. Its foot is
 * at (x, y) and it stands `h` tall. */
export function Cedar(props: {
  x: number;
  y: number;
  h: number;
  w?: number;
  fill?: string;
  snow?: boolean;
  bare?: boolean;
}): JSX.Element {
  const tiers = 5;
  const w = props.w ?? props.h * 0.26;
  let green = '';
  let white = '';
  for (let k = tiers - 1; k >= 0; k--) {
    const top = props.y - props.h + (props.h * 0.84 * k) / tiers;
    const bot = top + (props.h * 0.84) / tiers + props.h * 0.07;
    const hw = w * (0.3 + (0.7 * (k + 1)) / tiers);
    const th = bot - top;
    const x = props.x;
    green += `M${n(x)} ${n(top)}L${n(x + hw)} ${n(bot)}L${n(x + hw * 0.45)} ${n(bot - th * 0.12)}L${n(x)} ${n(bot)}L${n(x - hw * 0.45)} ${n(bot - th * 0.12)}L${n(x - hw)} ${n(bot)}Z`;
    white += `M${n(x)} ${n(top + th * 0.1)}L${n(x + hw * 0.92)} ${n(bot - th * 0.1)}L${n(x + hw * 0.4)} ${n(bot - th * 0.46)}L${n(x)} ${n(bot - th * 0.3)}L${n(x - hw * 0.4)} ${n(bot - th * 0.46)}L${n(x - hw * 0.92)} ${n(bot - th * 0.1)}Z`;
  }
  return (
    <g>
      <rect
        x={n(props.x - props.h * 0.025)}
        y={n(props.y - props.h * 0.14)}
        width={n(props.h * 0.05)}
        height={n(props.h * 0.14)}
        fill={INK.chaDeep}
      />
      <path
        class={props.bare ? undefined : 'k0'}
        fill={props.fill ?? INK.matsu}
        d={green}
      />
      <Show when={props.snow}>
        <path fill={INK.gofun} d={white} />
      </Show>
    </g>
  );
}

/** A banner on its pole, the pole's foot at (x, y): about 26 tall. */
export function Banner(
  props: Stand & {cloth?: string; mark?: string},
): JSX.Element {
  return (
    <g transform={stand(props)}>
      <path class="kl" d="M0 0v-26M0-25.4h6.8" />
      <path class="k" fill={props.cloth ?? INK.beni} d="M.6-25h6v16h-6z" />
      <circle cx="3.6" cy="-19" r="1.6" fill={props.mark ?? INK.gofun} />
    </g>
  );
}
