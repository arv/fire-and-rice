/**
 * The game's cursors: a forged arrowhead on a lacquered shaft, gilded over
 * a button and sealed in vermilion over a figure that explains itself;
 * four arrowheads round a ring for moving a work area; and a tsuba seen
 * face on for an armed order, its four openings the reticle and a gold
 * diamond where the order lands, with the order's own HUD glyph on a
 * lacquer disc beside it.
 *
 * One picture serves both cursors the game can have. The drawn one, while
 * the mouse is locked in full screen (input/mouseCapture.ts), puts the SVG
 * in the page. The system's own, everywhere else, takes it as a CSS cursor
 * through the --cur-* properties installCursors sets on the document:
 * stylesheets ask for `var(--cur-pointer, pointer)`, and the keyword after
 * the comma is both the fallback and how the drawn cursor tells which
 * shape a computed cursor meant.
 *
 * A strong dark outline round everything, so each reads on sand, on grass
 * and in a tree's shadow alike.
 */
import {glyphPaths, type GlyphName} from './icons.tsx';

export interface CursorArt {
  /** The picture, at the size it is shown, in CSS pixels. */
  svg: string;
  /** The pixel that is the pointer, from the picture's top left. */
  hot: readonly [number, number];
  /** What a browser that cannot show the picture shows instead. */
  fallback: string;
}

const OUTLINE = '#090706';
const GOLD = '#c99a3e';
const GOLD_LIGHT = '#e7c06a';
const SEAL = '#b3261e';
const IVORY = '#f6e7c4';

/** A willow-leaf blade pointing up, its tip at the origin, and its left face. */
const BLADE =
  'M0 0C2 4 3.8 7.4 3.7 10.2 3.6 12.2 2.3 13.9 1.5 15.2L-1.5 15.2' +
  'C-2.3 13.9-3.6 12.2-3.7 10.2-3.8 7.4-2 4 0 0Z';
const BLADE_LEFT =
  'M0 0C-2 4-3.8 7.4-3.7 10.2-3.6 12.2-2.3 13.9-1.5 15.2L0 15.2Z';
const SHAFT = 'M-1.35 17.2h2.7v9.6a1.35 1.35 0 0 1-2.7 0Z';
const COLLAR = 'M-1.7 15h3.4v2.4h-3.4Z';

interface Metal {
  light: string;
  mid: string;
  dark: string;
}
const STEEL: Metal = {light: '#f4f6f7', mid: '#b9c2c8', dark: '#5d676e'};
const GILT: Metal = {light: '#fff1c2', mid: '#e2b85a', dark: '#8f6320'};

/** The arrowhead's picture is drawn at 24 by 30 and shown this much larger:
 * a slim blade reads smaller than the system's arrow at the same size. */
const ARROW_SCALE = 7 / 6;

/** The tip, in the picture's own units: (0.2, 0.3) inside a view box that
 * starts at (-6, -1.5). */
const ARROW_HOT = [6.2 * ARROW_SCALE, 1.8 * ARROW_SCALE] as const;

function arrowhead(id: string, metal: Metal, extra = ''): string {
  const w = 24 * ARROW_SCALE;
  const h = 30 * ARROW_SCALE;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="-6 -1.5 24 30" fill="none">` +
    '<defs>' +
    `<linearGradient id="${id}l" x1="-4" y1="2" x2="0" y2="14" gradientUnits="userSpaceOnUse">` +
    `<stop offset="0" stop-color="${metal.light}"/><stop offset="1" stop-color="${metal.mid}"/></linearGradient>` +
    `<linearGradient id="${id}r" x1="0" y1="2" x2="4" y2="14" gradientUnits="userSpaceOnUse">` +
    `<stop offset="0" stop-color="${metal.mid}"/><stop offset="1" stop-color="${metal.dark}"/></linearGradient>` +
    `<linearGradient id="${id}s" x1="-1.4" x2="1.4" gradientUnits="userSpaceOnUse">` +
    '<stop offset="0" stop-color="#4a2a1c"/><stop offset=".45" stop-color="#2a150d"/><stop offset="1" stop-color="#140a06"/></linearGradient>' +
    '</defs>' +
    '<g transform="translate(0.2 0.3) rotate(-27)">' +
    `<path d="${BLADE}${COLLAR}${SHAFT}" stroke="${OUTLINE}" stroke-width="2.4" stroke-linejoin="round"/>` +
    `<path d="${SHAFT}" fill="url(#${id}s)"/>` +
    // The binding: two turns of red silk.
    `<path d="M-1.35 20.4h2.7v1.3h-2.7zM-1.35 23.4h2.7v1.3h-2.7z" fill="#a3281d"/>` +
    `<path d="${BLADE}" fill="url(#${id}r)"/>` +
    `<path d="${BLADE_LEFT}" fill="url(#${id}l)"/>` +
    // The ridge down the middle, and the glint on the lit edge.
    `<path d="M0 .8V15" stroke="${metal.dark}" stroke-width=".5" stroke-opacity=".8"/>` +
    '<path d="M-1.5 4.6C-2.6 6.8-3.1 8.6-3 10.4" stroke="#fff" stroke-opacity=".85" stroke-width=".7" stroke-linecap="round"/>' +
    `<rect x="-1.7" y="15" width="3.4" height="2.4" rx=".4" fill="${GOLD}"/>` +
    '<path d="M-1.7 15.5h3.4" stroke="#f3d690" stroke-width=".5"/>' +
    '</g>' +
    extra +
    '</svg>'
  );
}

/** A vermilion seal with a question mark, pressed beside the arrowhead. */
const QUESTION_SEAL =
  '<g transform="rotate(-6 12 20.4)">' +
  `<rect x="7.2" y="15.6" width="9.6" height="9.6" rx="1.3" fill="${SEAL}" stroke="${OUTLINE}" stroke-width="1.2"/>` +
  '<path d="M10.4 18.6a1.75 1.75 0 1 1 2.5 1.6c-.5.2-.75.55-.75 1v.35" stroke="#fbefd8" stroke-width="1.25" stroke-linecap="round"/>' +
  '<circle cx="12.15" cy="23.3" r=".72" fill="#fbefd8"/>' +
  '</g>';

/** Four arrowheads pointing out from a gold ring; drawn in closer while
 * the work area is held. */
function spread(id: string, held: boolean): string {
  const r = held ? 8.6 : 10;
  const head = (turn: number): string =>
    `<g transform="translate(16 16) rotate(${turn}) translate(0 ${-r - 5.5})">` +
    `<path d="M0 0l4 5.2H-4Z" stroke="${OUTLINE}" stroke-width="2.2" stroke-linejoin="round"/>` +
    `<path d="M0 0l4 5.2H-4Z" fill="url(#${id})"/>` +
    `<path d="M0 .6V5" stroke="${STEEL.dark}" stroke-width=".5"/>` +
    '</g>';
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" fill="none">' +
    `<defs><linearGradient id="${id}" x1="-4" x2="4" gradientUnits="userSpaceOnUse">` +
    `<stop offset="0" stop-color="${STEEL.light}"/><stop offset=".5" stop-color="${STEEL.mid}"/><stop offset="1" stop-color="${STEEL.dark}"/></linearGradient></defs>` +
    `<circle cx="16" cy="16" r="4.2" stroke="${OUTLINE}" stroke-width="3.4"/>` +
    `<circle cx="16" cy="16" r="4.2" stroke="${GOLD}" stroke-width="1.4"/>` +
    [0, 90, 180, 270].map(head).join('') +
    '</svg>'
  );
}

/** The tsuba's four arcs, round the point at (16, 16). */
const ARCS =
  'M16 5.5a10.5 10.5 0 0 1 9.4 5.8M26.5 16a10.5 10.5 0 0 1-5.8 9.4' +
  'M16 26.5a10.5 10.5 0 0 1-9.4-5.8M5.5 16a10.5 10.5 0 0 1 5.8-9.4';

/** A glyph on a lacquer disc at the reticle's lower right, drawn the way
 * the HUD draws it (icons.tsx: a 24-unit grid, `f:` for a filled path). */
function badge(glyph: GlyphName): string {
  const paths = glyphPaths(glyph)
    .map(d =>
      d.startsWith('f:')
        ? `<path d="${d.slice(2)}" fill="${IVORY}"/>`
        : `<path d="${d}" stroke="${IVORY}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`,
    )
    .join('');
  return (
    `<circle cx="34" cy="34" r="7.4" fill="#16100c" stroke="${OUTLINE}" stroke-width="1.6"/>` +
    `<circle cx="34" cy="34" r="6.6" stroke="${GOLD}" stroke-width=".7"/>` +
    `<g transform="translate(29.1 29.1) scale(.41)">${paths}</g>`
  );
}

/** Red lacquer for the orders that fight, iron for the ones that walk. */
function tsuba(id: string, lacquer: boolean, glyph?: GlyphName): string {
  const [from, to] = lacquer ? ['#d0473a', '#7a1610'] : ['#6f777c', '#2b3034'];
  const size = glyph ? 42 : 32;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="none">` +
    `<defs><linearGradient id="${id}" x1="6" y1="6" x2="26" y2="26" gradientUnits="userSpaceOnUse">` +
    `<stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>` +
    `<path d="${ARCS}" stroke="${OUTLINE}" stroke-width="4.6" stroke-linecap="round"/>` +
    `<path d="${ARCS}" stroke="url(#${id})" stroke-width="2.6" stroke-linecap="round"/>` +
    // The seppa: a gold line just inside the ring.
    `<path d="${ARCS}" stroke="${GOLD_LIGHT}" stroke-width=".55" stroke-linecap="round" transform="translate(16 16) scale(.84) translate(-16 -16)"/>` +
    `<path d="M16 13.2l2.8 2.8-2.8 2.8-2.8-2.8z" fill="${OUTLINE}"/>` +
    `<path d="M16 14.3l1.7 1.7-1.7 1.7-1.7-1.7z" fill="${GOLD_LIGHT}"/>` +
    (glyph ? badge(glyph) : '') +
    '</svg>'
  );
}

const CENTRE = [16, 16] as const;

/** Every cursor, by the name a stylesheet or the canvas asks for it by. The
 * first six are CSS's own keywords; the rest are the armed orders
 * (input/orders.ts). */
const CURSORS = {
  default: {
    svg: arrowhead('cur-a', STEEL),
    hot: ARROW_HOT,
    fallback: 'default',
  },
  pointer: {svg: arrowhead('cur-p', GILT), hot: ARROW_HOT, fallback: 'pointer'},
  help: {
    svg: arrowhead('cur-h', STEEL, QUESTION_SEAL),
    hot: ARROW_HOT,
    fallback: 'help',
  },
  grab: {svg: spread('cur-g', false), hot: CENTRE, fallback: 'grab'},
  grabbing: {svg: spread('cur-gg', true), hot: CENTRE, fallback: 'grabbing'},
  crosshair: {svg: tsuba('cur-c', false), hot: CENTRE, fallback: 'crosshair'},
  attack: {
    svg: tsuba('cur-at', true, 'soldier'),
    hot: CENTRE,
    fallback: 'crosshair',
  },
  move: {
    svg: tsuba('cur-mv', false, 'move'),
    hot: CENTRE,
    fallback: 'crosshair',
  },
  patrol: {
    svg: tsuba('cur-pt', false, 'patrol'),
    hot: CENTRE,
    fallback: 'crosshair',
  },
  volley: {
    svg: tsuba('cur-vl', true, 'volley'),
    hot: CENTRE,
    fallback: 'crosshair',
  },
} as const satisfies Record<string, CursorArt>;

export type CursorName = keyof typeof CURSORS;

export function cursorArt(name: CursorName): CursorArt {
  return CURSORS[name];
}

/** A cursor as CSS takes it: the picture, its hotspot, and the keyword a
 * browser falls back to. */
export function cursorCss(name: CursorName): string {
  const {svg, hot, fallback} = CURSORS[name];
  const url = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  return `url("${url}") ${Math.round(hot[0])} ${Math.round(hot[1])}, ${fallback}`;
}

/**
 * The cursor a computed `cursor` value names, or null for one that is not
 * ours. The fallback keyword closes the value, so the last word names the
 * shape: `url("…") 7 2, pointer` is the pointer, as is plain `pointer`.
 */
export function cursorNamed(computed: string): CursorName | null {
  const word = computed.slice(computed.lastIndexOf(',') + 1).trim();
  return word in CURSORS ? (word as CursorName) : null;
}

/** Hand the system's cursor the same pictures, on every screen: each as a
 * --cur-<name> property on the document, and the arrow as its own. */
export function installCursors(root: HTMLElement): void {
  for (const name of Object.keys(CURSORS) as CursorName[]) {
    root.style.setProperty(`--cur-${name}`, cursorCss(name));
  }
  root.style.cursor = 'var(--cur-default)';
}
