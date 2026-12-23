/**
 * The build fan as SVG markup, for one frame of its motion (BuildFan.tsx
 * owns the motion; shape.ts the geometry). Slate blades with a pale line
 * inside an ink edge; vermilion for what is chosen: the seal, the open
 * category and the building under the pointer are one solid piece, joined
 * by a thread.
 *
 * Drawn as a string, not as components: every piece moves every frame while
 * the fan opens, and one assignment is the cheapest way to say so.
 */
import {clamp, lerp} from '../../shared/math';
import {splitAtKey} from '../splitAtKey';
import {outline} from './outline';
import {
  BLADE_IN,
  CAT_CHOSEN,
  CAT_GROW,
  CAT_ICON,
  CAT_IN,
  CAT_OUT,
  EDGE,
  GAP,
  HEAD_END,
  HEAD_PAD,
  LOCKED_TIP,
  NECK,
  NO_GLIDE,
  SEAL_PATH,
  SWEEP,
  THREAD_IN,
  THREAD_OUT,
  TIP,
  at,
  bladeSlots,
  bladeWithHead,
  catSlot,
  easeOpen,
  easeShut,
  head,
  litGaps,
  segment,
  type Glide,
  type Head,
  type Slot,
  type View,
} from './shape';

const SLATE = '#2b3547';
const SLATE_LIT = '#3a4760';
const SLATE_WARM = '#333e53';
const DARK = '#252d3c';
const INK = '#161b26';
const PALE = '#f3e8c8';
const LINE = '#efe3cb';
const VERMILION = '#b4472a';
const VERMILION_FLASH = '#d2603d';
const VERMILION_LINE = '#f7dcc0';
const GOLD = '#ffd27a';
const GOLD_LIT = '#ffe9a8';
/** Ink on vermilion, its quieter second, and the same two on slate. */
const ON_VERMILION = '#fff6e4';
const ON_VERMILION_DIM = '#ffe9d2';
const DIM = '#c3c8d3';
const LOCKED_INK = '#a9b0bf';
const ABSENT_INK = '#6f7889';

const MINCHO = "'Shippori Mincho B1', serif";
const FIRA = "'Fira Sans Condensed', sans-serif";

/** What a head's words are set in. */
const TITLE = 22;
const WORDS = 14.5;
const LEADING = 18;
const COST_ROW = 22;
const NOTE_ROW = 24;
const CHORD = 12.5;

/** A building as the fan shows it. */
export interface Blade {
  name: string;
  /** Its letter in the build chord, and the whole chord. */
  key: string;
  chord: string;
  /** Why it cannot be built, or null. */
  lock: string | null;
  cost: readonly (readonly [paths: readonly string[], n: number])[];
  /** What it does, a paragraph each. */
  words: readonly string[];
  /** Its ground and size. */
  site: string;
}

export interface Cat {
  icon: readonly string[];
  blades: readonly Blade[];
}

let pen: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();

/** How wide `text` is, in the fan's units. */
function measure(
  text: string,
  size: number,
  weight: number,
  face: string,
): number {
  const font = `${weight} ${size}px ${face}`;
  const key = `${font}|${text}`;
  let w = widths.get(key);
  if (w === undefined) {
    // No page: a test, which wants no more than a likely width.
    pen ??=
      typeof document === 'undefined'
        ? null
        : document.createElement('canvas').getContext('2d');
    if (!pen) return text.length * size * 0.5;
    pen.font = font;
    w = pen.measureText(text).width;
    widths.set(key, w);
  }
  return w;
}

/** A face has come in since: what was measured in its stand-in is wrong. */
export function forgetWidths(): void {
  widths.clear();
}

const esc = (s: string): string =>
  s.replace(/[&<>]/g, c => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'));

function words(
  x: number,
  y: number,
  text: string,
  size: number,
  weight: number,
  face: string,
  fill: string,
  more = '',
): string {
  return `<text x="${x}" y="${y}" font-family="${face}" font-weight="${weight}" font-size="${size}" fill="${fill}" ${more}>${text}</text>`;
}

/** An icon (icons.tsx) about the origin. */
function icon(paths: readonly string[], ink: string, scale: number): string {
  return (
    `<g transform="scale(${scale}) translate(-12,-12)" fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">` +
    paths
      .map(d =>
        d.startsWith('f:')
          ? `<path fill="${ink}" stroke="none" d="${d.slice(2)}"/>`
          : `<path d="${d}"/>`,
      )
      .join('') +
    '</g>'
  );
}

function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const longer = line === '' ? word : `${line} ${word}`;
    if (line !== '' && measure(longer, WORDS, 600, FIRA) > width) {
      lines.push(line);
      line = word;
    } else line = longer;
  }
  if (line !== '') lines.push(line);
  return lines;
}

function costRow(b: Blade, ink: string): [markup: string, width: number] {
  let x = 0;
  let out = '';
  for (const [paths, n] of b.cost) {
    out +=
      `<g transform="translate(${x + 7},0)">${icon(paths, ink, 0.6)}</g>` +
      words(x + 17, 0.5, String(n), 13.5, 600, FIRA, ink);
    x += n > 9 ? 36 : 29;
  }
  if (b.cost.length > 0) x += 8;
  out += words(x, 0.5, esc(b.site), 13.5, 600, FIRA, ink);
  return [out, x + measure(b.site, 13.5, 600, FIRA)];
}

/** A blade's head: its words laid out, and where that puts it. */
export interface HeadLayout {
  head: Head;
  lines: readonly string[];
  /** The lock's reason, or what a finger does next. */
  note: string | null;
  height: number;
}

/** The line lengths tried, shortest first. */
const WRAPS = [230, 270, 310, 360, 420, 500];
/** More lines than this and a longer line is tried. */
const EASY_LINES = 7;

/**
 * The head of `b` on the blade in `s`. Its words are wrapped to the
 * shortest line that leaves them few enough to read at a glance and the
 * head on the screen; failing that, to the line that fits the screen best.
 */
export function headLayout(
  b: Blade,
  s: Slot,
  note: string | null,
  chord: boolean,
  view: View,
): HeadLayout {
  const fixed = Math.max(
    measure(b.name, TITLE, 700, MINCHO) +
      (chord ? 18 + measure(b.chord, CHORD, 600, FIRA) : 0),
    costRow(b, '')[1],
    note ? measure(note, 14, 600, MINCHO) + (b.lock ? 19 : 0) : 0,
  );
  let best: HeadLayout | undefined;
  let bestOver = Infinity;
  for (const width of WRAPS) {
    const lines = b.words.flatMap(p => wrap(p, width));
    const height =
      TITLE + 10 + LEADING * lines.length + COST_ROW + (note ? NOTE_ROW : 0);
    const longest = Math.max(
      fixed,
      ...lines.map(l => measure(l, WORDS, 600, FIRA)),
    );
    const h = head(s, longest, height, view);
    const over = Math.max(0, 2 * h.half - (h.hi - h.lo));
    // A tie goes to the longer line: fewer of them.
    if (over <= bestOver) {
      best = {head: h, lines, note, height};
      bestOver = over;
    }
    if (over === 0 && lines.length <= EASY_LINES) break;
  }
  return best!;
}

/** A name with its key's letter in gold where it stands in the word; as a
 * key cap while the chord waits for it. */
function keyed(
  x: number,
  b: Blade,
  size: number,
  weight: number,
  ink: string,
  onVermilion: boolean,
  cap: boolean,
): string {
  const parts = splitAtKey(b.name, b.key);
  if (!parts) return words(x, 0, esc(b.name), size, weight, MINCHO, ink);
  const [before, letter, after] = parts;
  const x0 = x + measure(before, size, weight, MINCHO);
  const w = measure(letter, size, weight, MINCHO);
  const gold = cap ? INK : onVermilion ? GOLD_LIT : GOLD;
  return (
    (cap
      ? `<rect x="${x0 - 2}" y="${-size * 0.47}" width="${w + 4}" height="${size * 1.24}" rx="2.5" fill="${GOLD}"/>`
      : '') +
    words(
      x,
      0,
      `${esc(before)}<tspan fill="${gold}">${esc(letter)}</tspan>${esc(after)}`,
      size,
      weight,
      MINCHO,
      ink,
    )
  );
}

function solid(parts: readonly string[], fill: string, line: string): string {
  const o = outline(parts);
  return (
    `<path d="${o.edge}" fill="${fill}" stroke="${INK}" stroke-width="3" stroke-linejoin="round" paint-order="stroke"/>` +
    `<path d="${o.inner}" fill="none" stroke="${line}" stroke-width="1.3" stroke-linejoin="round" opacity=".85"/>`
  );
}

const faded = (opacity: number, inside: string): string =>
  `<g opacity="${clamp(opacity, 0, 1).toFixed(3)}">${inside}</g>`;

/** A gold line round what the Tab key is on, where no pointer shows it. */
function focusRing(sc: Scene): string {
  if (sc.focus === null || (sc.focus >= 0 && sc.open < 1)) return '';
  const s = catSlot(Math.max(sc.focus, 0), sc.cats.length);
  const d = sc.focus < 0 ? SEAL_PATH : segment(CAT_IN, CAT_OUT, s.a0, s.a1);
  return `<path d="${outline([d]).edge}" fill="none" stroke="${GOLD}" stroke-width="2.5"/>`;
}

/** One frame. Every number that moves is as BuildFan.tsx has it now. */
export interface Scene {
  cats: readonly Cat[];
  /** The category shown as chosen, or -1 while the buildings are folded. */
  chosen: number;
  /** The category whose buildings are drawn: it lags `chosen` while one
   * set folds away for the next. */
  shown: number;
  /** The category and the blade under the pointer, or -1. */
  overCat: number;
  over: number;
  /** How far open the fan is, and its buildings: 0 to 1, and which way
   * each is going. */
  open: number;
  closing: boolean;
  unfolded: number;
  folding: boolean;
  /** Per category, how far it has grown as the chosen one. */
  catLit: readonly number[];
  /** Per blade of `shown`: how far it has widened, and its head grown. */
  lit: readonly number[];
  grown: readonly number[];
  /** What is left of the head's glide from the blade it came from. */
  glide: Glide;
  /** The angles the thread reaches between. */
  thread: readonly [number, number];
  /** A building has just been picked. */
  flash: boolean;
  /** What the Tab key is on: the seal (-1), a category, or nothing. */
  focus: number | null;
  /** The chord waits for a building's letter. */
  caps: boolean;
  /** Whether the keys are shown: not where there is no keyboard. */
  keys: boolean;
  headOf(index: number): HeadLayout;
  lockIcon: readonly string[];
  sealIcon: readonly string[];
  /** Where the seal's ink goes (shape.ts: sealInk). */
  sealInk: readonly [number, number];
}

export function draw(sc: Scene): string {
  let under = '';
  let mid = '';
  let text = '';
  let top = '';
  const chosenParts: string[] = [];
  const eo = sc.closing ? easeShut(sc.open) : easeOpen(sc.open);
  const n = sc.cats.length;

  let chosen: {s: Slot; g0: number; g1: number} | undefined;
  if (sc.open > 0.02) {
    sc.cats.forEach((cat, k) => {
      const s = catSlot(k, n);
      if (k === sc.chosen) {
        const grow = lerp(GAP, GAP - CAT_GROW, (sc.catLit[k] ?? 0) * sc.open);
        chosen = {s, g0: k === 0 ? EDGE : grow, g1: k === n - 1 ? EDGE : grow};
        return;
      }
      const absent = cat.blades.length === 0;
      under += faded(
        sc.open * 3,
        solid(
          [segment(CAT_IN, lerp(CAT_IN + 6, CAT_OUT, eo), s.a0, s.a1)],
          absent ? DARK : k === sc.overCat ? SLATE_LIT : SLATE,
          LINE,
        ),
      );
      text += faded(
        eo * 4 - 3,
        `<g transform="translate(${at(CAT_ICON, s.mid)})">${icon(cat.icon, absent ? ABSENT_INK : PALE, 1)}</g>`,
      );
    });
  }

  const blades = sc.cats[sc.shown]?.blades ?? [];
  const from = catSlot(sc.shown, n).mid;
  const slots = bladeSlots(blades.length, from);
  let anyHead = false;
  let litGap: readonly [number, number] = [GAP, GAP];
  if (sc.unfolded > 0.02) {
    blades.forEach((b, i) => {
      const s = slots[i]!;
      // Those nearest their category come out first.
      const p = sc.unfolded * 1.45 - (0.45 * Math.abs(s.mid - from)) / SWEEP;
      const e = sc.folding ? easeShut(p) : easeOpen(p);
      if (e < 0.01) return;
      const free = b.lock === null;
      const grown = sc.grown[i] ?? 0;
      const lit = sc.lit[i] ?? 0;
      // A lit blade folds away with the rest, not after them.
      const hot = (lit > 0.02 || grown > 0.02) && e > 0.98;
      const layout = hot ? sc.headOf(i) : undefined;
      const glide = hot && i === sc.over ? sc.glide : NO_GLIDE;
      // Only the blade under the pointer is vermilion; one the pointer
      // has left for another is slate at once.
      const can = hot && free && (i === sc.over || sc.over < 0);
      const ink = can ? ON_VERMILION : free || hot ? PALE : LOCKED_INK;
      const dim = can ? ON_VERMILION_DIM : DIM;
      if (layout) {
        const d = bladeWithHead(s, layout.head, lit, grown, glide);
        if (can) {
          chosenParts.push(d);
          anyHead = true;
          if (i === sc.over) litGap = litGaps(s, lit);
        } else {
          mid += solid(
            [d],
            i === sc.over ? SLATE_WARM : free ? SLATE : DARK,
            LINE,
          );
        }
      } else {
        under += faded(
          e * 4,
          solid(
            [
              segment(
                BLADE_IN,
                lerp(BLADE_IN + 6, free ? TIP : LOCKED_TIP, e),
                s.a0,
                s.a1,
              ),
            ],
            free ? SLATE : DARK,
            LINE,
          ),
        );
      }
      const narrow = s.a1 - s.a0 < 12;
      let name = `<g opacity="${clamp(e * 4 - 3, 0, 1).toFixed(3)}" transform="rotate(${(s.mid - 90).toFixed(2)})">`;
      if (!free) {
        name += `<g transform="translate(${BLADE_IN + 17},0)">${icon(sc.lockIcon, ink, 0.55)}</g>`;
      }
      name +=
        keyed(
          BLADE_IN + (free ? 13 : 30),
          sc.keys ? b : {...b, key: ''},
          free ? (narrow ? 15 : 16.5) : 13.5,
          free ? 700 : 500,
          ink,
          can,
          sc.caps && sc.keys,
        ) + '</g>';
      if (!layout) {
        text += name;
        return;
      }
      top += name;
      const {head: h, lines, note, height} = layout;
      const x = NECK + HEAD_PAD;
      const y = -height / 2 + 11;
      const turn = h.mid + (glide[0] + glide[1]) / 2 - 90;
      const foot = y + 32 + LEADING * lines.length;
      let inside =
        words(x, y, esc(b.name), TITLE, 700, MINCHO, ink) +
        (sc.keys
          ? words(
              h.end - HEAD_END,
              y + 1,
              esc(b.chord),
              CHORD,
              600,
              FIRA,
              can ? GOLD_LIT : GOLD,
              'text-anchor="end" opacity=".9"',
            )
          : '') +
        // A rule drawn with a brush under the name.
        `<path transform="translate(${x},${y + 34})" d="M0 -19h92l-30 1.4 30 1v.6c-40 .4-70 1-88 1.4-3 0-4-1.2-4-2.2z" fill="${can ? '#ffd9c0' : VERMILION}" opacity=".9"/>`;
      lines.forEach((l, j) => {
        inside += words(x, y + 32 + LEADING * j, esc(l), WORDS, 600, FIRA, dim);
      });
      inside += `<g transform="translate(${x},${foot + 5})">${costRow(b, dim)[0]}</g>`;
      if (note) {
        const at = foot + 6 + COST_ROW;
        inside +=
          (b.lock
            ? `<g transform="translate(${x + 7},${at})">${icon(sc.lockIcon, GOLD, 0.55)}</g>`
            : '') +
          words(
            x + (b.lock ? 19 : 0),
            at,
            esc(note),
            14,
            600,
            MINCHO,
            b.lock ? GOLD : dim,
            'font-style="italic"',
          );
      }
      top += `<g opacity="${clamp(grown * 3 - 2, 0, 1).toFixed(3)}" transform="rotate(${turn.toFixed(2)})">${inside}</g>`;
    });
  }

  let chosenIcon = '';
  if (chosen) {
    const {s, g0, g1} = chosen;
    const [t0, t1] = sc.thread;
    if (anyHead) {
      chosenParts.push(
        segment(
          THREAD_IN,
          THREAD_OUT,
          Math.min(s.a0, t0),
          Math.max(s.a1, t1),
          t0 < s.a0 ? litGap[0] : g0,
          t1 > s.a1 ? litGap[1] : g1,
        ),
      );
    }
    chosenParts.push(
      segment(
        50,
        anyHead ? THREAD_OUT : lerp(CAT_IN - 2, CAT_CHOSEN, eo),
        s.a0,
        s.a1,
        g0,
        g1,
      ),
    );
    chosenIcon = faded(
      eo * 4 - 3,
      `<g transform="translate(${at(CAT_ICON, s.mid)})">${icon(sc.cats[sc.chosen]!.icon, '#fff3da', 1.1)}</g>`,
    );
  }
  chosenParts.push(SEAL_PATH);

  return (
    under +
    text +
    mid +
    solid(chosenParts, sc.flash ? VERMILION_FLASH : VERMILION, VERMILION_LINE) +
    top +
    chosenIcon +
    `<g transform="translate(${sc.sealInk[0]},${sc.sealInk[1]})">${icon(sc.sealIcon, '#fbecd4', 1.25)}</g>` +
    focusRing(sc)
  );
}
