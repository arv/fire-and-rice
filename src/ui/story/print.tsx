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

/** A line drawn through points in one movement of the hand: no corners. */
export function curve(pts: readonly Pt[], close = false): string {
  const at = (i: number): Pt =>
    close
      ? pts[(i + pts.length) % pts.length]!
      : pts[Math.max(0, Math.min(pts.length - 1, i))]!;
  const last = close ? pts.length : pts.length - 1;
  let d = `M${n(pts[0]![0])} ${n(pts[0]![1])}`;
  for (let i = 0; i < last; i++) {
    const [ax, ay] = at(i - 1);
    const [bx, by] = at(i);
    const [cx, cy] = at(i + 1);
    const [dx, dy] = at(i + 2);
    d += `C${n(bx + (cx - ax) / 6)} ${n(by + (cy - ay) / 6)} ${n(cx - (dx - bx) / 6)} ${n(cy - (dy - by) / 6)} ${n(cx)} ${n(cy)}`;
  }
  return close ? `${d}Z` : d;
}

/** The same line as ground: closed down to `floor`. */
export function slope(pts: readonly Pt[], floor: number): string {
  return `${curve(pts)}L${n(pts[pts.length - 1]![0])} ${floor}L${n(pts[0]![0])} ${floor}Z`;
}

/** A point `t` of the way along a line of points. */
export function along(pts: readonly Pt[], t: number): Pt {
  const lens = pts
    .slice(1)
    .map(([x, y], i) => Math.hypot(x - pts[i]![0], y - pts[i]![1]));
  let left = t * lens.reduce((a, b) => a + b, 0);
  for (let i = 0; i < lens.length; i++) {
    if (left <= lens[i]! || i === lens.length - 1) {
      const k = left / (lens[i]! || 1);
      return [
        pts[i]![0] + (pts[i + 1]![0] - pts[i]![0]) * k,
        pts[i]![1] + (pts[i + 1]![1] - pts[i]![1]) * k,
      ];
    }
    left -= lens[i]!;
  }
  return pts[0]!;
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

/**
 * What every picture is printed with, by id: the knife's unsteadiness in a
 * cut line, the paper's tooth, the plank's grain, the unevenness of a rubbed
 * colour, the fades a printer wipes into a block, and the sea's wave.
 * Written into each picture: the same ids with the same meaning everywhere.
 */
export function Kit(): JSX.Element {
  return (
    <defs>
      {/* The press. The picture wanders a little, as a knife does; the key
       * block's black is lifted out of it, swells and thins as cut lines do,
       * and is laid back over the colour, which sits a hair off register. */}
      <filter
        id="uk-press"
        x="-2%"
        y="-2%"
        width="104%"
        height="104%"
        color-interpolation-filters="sRGB"
      >
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.028"
          numOctaves="2"
          seed="11"
          result="slow"
        />
        <feDisplacementMap
          in="SourceGraphic"
          in2="slow"
          scale="2.4"
          xChannelSelector="R"
          yChannelSelector="G"
          result="hand"
        />
        <feMorphology in="hand" operator="dilate" radius="0.42" result="flat" />
        <feOffset in="flat" dx="0.7" dy="0.4" result="colour" />
        <feColorMatrix
          in="hand"
          type="matrix"
          values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -9 -9 -9 4.6 0"
          result="dark"
        />
        <feGaussianBlur in="dark" stdDeviation="0.3" result="soft" />
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.16"
          numOctaves="2"
          seed="4"
          result="bite"
        />
        <feComposite
          in="soft"
          in2="bite"
          operator="arithmetic"
          k1="0"
          k2="1"
          k3="0.4"
          k4="-0.2"
          result="bitten"
        />
        <feColorMatrix
          in="bitten"
          type="matrix"
          values="0 0 0 0 0.105  0 0 0 0 0.098  0 0 0 0 0.125  0 0 0 8 -3.2"
          result="key"
        />
        <feMerge>
          <feMergeNode in="colour" />
          <feMergeNode in="key" />
        </feMerge>
      </filter>
      {/* The same knife on the lettering, which has to stay read. */}
      <filter id="uk-cut" x="-4%" y="-4%" width="108%" height="108%">
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.09"
          numOctaves="2"
          seed="7"
        />
        <feDisplacementMap in="SourceGraphic" scale="1.1" />
      </filter>
      {/* Where the block did not take the colour: flecks of bare paper. */}
      <filter id="uk-skip" x="0" y="0" width="100%" height="100%">
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.06 1.1"
          numOctaves="2"
          seed="31"
        />
        <feColorMatrix
          type="matrix"
          values="0 0 0 0 0.94  0 0 0 0 0.89  0 0 0 0 0.78  -13 0 0 0 4.3"
        />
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
      <g filter="url(#uk-press)">
        <g clip-path={`url(#${clip})`}>{props.children}</g>
        <rect
          class="border"
          x="5"
          y="5"
          width={props.width - 10}
          height={props.height - 10}
        />
      </g>
      <g filter="url(#uk-cut)">{props.over}</g>
      <g clip-path={`url(#${clip})`}>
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
        <rect
          class="skip"
          width={props.width}
          height={props.height}
          filter="url(#uk-skip)"
        />
      </g>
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
