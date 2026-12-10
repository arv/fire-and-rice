/**
 * The game's cursors. The everyday ones keep the platform's shapes (the
 * arrow, the hand over anything clickable, the arrow with a question mark
 * over a figure that explains itself, the open and closed hand for moving
 * a work area) in black lacquer with a gold rim. An armed order has a
 * tsuba seen face on, its four openings the reticle and a gold diamond
 * where the order lands, with the order's HUD glyph on a lacquer disc
 * beside it, so the player can see which order the next click gives.
 *
 * One picture serves both cursors the game can have. The drawn one, while
 * the mouse is locked in full screen (input/mouseCapture.ts), puts the SVG
 * in the page. The system's own, everywhere else, takes it as a CSS cursor
 * through the --cur-* properties installCursors sets on the document:
 * stylesheets ask for `var(--cur-pointer, pointer)`, and the keyword that
 * closes the value is how the drawn cursor tells which shape a computed
 * cursor meant.
 */
import {glyphPaths, type GlyphName} from './icons.tsx';

export interface CursorArt {
  /** The picture, at the size it is shown, in CSS pixels. */
  svg: string;
  /** The pixel that is the pointer, from the picture's top left. */
  hot: readonly [number, number];
  /** The CSS keyword it stands for, and falls back to. */
  fallback: string;
}

const OUTLINE = '#090706';
const GOLD = '#c99a3e';
const GOLD_LIGHT = '#e7c06a';
const IVORY = '#f6e7c4';

/**
 * The everyday shapes keep the platform's proportions, so the hand reads
 * as a hand at a glance, but in black lacquer with a gold rim: a black
 * outline outside the gold, so the edge holds on dark ground and light.
 * Each part is drawn as a layer at a time across all its paths (outline,
 * rim, body), so overlapping paths merge into one silhouette.
 */
const LACQUER = '#1a120d';
const RIM = '#d9b25e';

interface Part {
  d: string;
  /** A stroked line of this width rather than a filled shape. */
  line?: number;
}

function lacquer(
  w: number,
  h: number,
  parts: readonly Part[],
  extra = '',
): string {
  const layer = (stroke: string, grow: number, fill: string): string =>
    parts
      .map(({d, line}) =>
        line === undefined
          ? `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${grow}" stroke-linejoin="round"/>`
          : `<path d="${d}" stroke="${stroke}" stroke-width="${line + grow}" stroke-linecap="round"/>`,
      )
      .join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none">` +
    layer(OUTLINE, 3.4, OUTLINE) +
    layer(RIM, 1.6, RIM) +
    layer(LACQUER, 0, LACQUER) +
    extra +
    '</svg>'
  );
}

const ARROW: Part = {
  d: 'M3 2 3 24.5 8.6 19.3 12.4 28 16.2 26.4 12.5 17.9 19.8 17.5Z',
};
/** A glint down the lit edge, as on a lacquered surface. */
const GLINT =
  '<path d="M4.7 6.4V16" stroke="#fff3d6" stroke-opacity=".5" stroke-width=".9" stroke-linecap="round"/>';

const HAND: Part = {
  d:
    'M8.5 16.5V4.6a2.1 2.1 0 0 1 4.2 0v7.2a2 2 0 0 1 4 0v1.4a2 2 0 0 1 4 0v1.2a2 2 0 0 1 4 0v6.4' +
    'c0 4.8-3.1 8.2-7.9 8.2-4 0-6.2-1.6-7.7-4.4l-3.1-5.4a2.05 2.05 0 0 1 3.5-2.2z',
};
/** The creases between the fingers. */
const KNUCKLES =
  '<path d="M12.7 11.8v5M16.7 13.2v4M20.7 14.4v3.2" stroke="' +
  RIM +
  '" stroke-opacity=".7" stroke-width=".8" stroke-linecap="round"/>';

/** A vermilion seal with a question mark, pressed beside the arrow. */
const QUESTION =
  '<circle cx="20.5" cy="23.5" r="5.6" fill="#b3261e" stroke="' +
  OUTLINE +
  '" stroke-width="1.4"/>' +
  '<path d="M18.6 22.2a1.95 1.95 0 1 1 2.7 1.8c-.5.2-.8.6-.8 1.1v.4" stroke="#fbf3e0" stroke-width="1.3" stroke-linecap="round"/>' +
  '<circle cx="20.5" cy="27" r=".75" fill="#fbf3e0"/>';

/** An open hand, fingers spread, or a closed one holding on. */
function grip(closed: boolean): Part[] {
  const fingers = closed
    ? ['M9 13v2', 'M12.5 12v2.6', 'M16 12v2.6', 'M19.3 13v2.4']
    : ['M8.2 8v8', 'M11.8 5.2v9.5', 'M15.4 5.6v9.5', 'M19 8.4v7.4'];
  const thumb = closed ? 'M6 16.6l2 2.2' : 'M4.4 14.4l3.4 4.2';
  const palm = closed
    ? 'M6.7 14h14.5v5.4c0 3.3-2.6 5.9-5.9 5.9h-2.8c-3.2 0-5.8-2.6-5.8-5.8z'
    : 'M6.4 14.2h14.4v5.4c0 3.3-2.6 5.9-5.9 5.9h-2.7c-3.2 0-5.8-2.6-5.8-5.8z';
  return [
    ...fingers.map(d => ({d, line: 3.2})),
    {d: thumb, line: 3.2},
    {d: palm},
  ];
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
const TIP = [3, 2] as const;

/** Every cursor, by the name a stylesheet or the canvas asks for it by. The
 * first six are CSS's own keywords; the rest are the armed orders
 * (input/orders.ts). */
const CURSORS = {
  default: {
    svg: lacquer(22, 31, [ARROW], GLINT),
    hot: TIP,
    fallback: 'default',
  },
  pointer: {
    svg: lacquer(30, 32, [HAND], KNUCKLES),
    hot: [11, 3],
    fallback: 'pointer',
  },
  help: {
    svg: lacquer(28, 31, [ARROW], GLINT + QUESTION),
    hot: TIP,
    fallback: 'help',
  },
  grab: {svg: lacquer(28, 28, grip(false)), hot: [14, 14], fallback: 'grab'},
  grabbing: {
    svg: lacquer(28, 28, grip(true)),
    hot: [14, 18],
    fallback: 'grabbing',
  },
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
  raid: {
    svg: tsuba('cur-rd', true, 'autumn'),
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
  return `url("${url}") ${hot[0]} ${hot[1]}, ${fallback}`;
}

/**
 * The cursor a computed `cursor` value names, or null for one that is not
 * ours. The keyword closes the value, so the last word names the shape:
 * `url("…") 16 16, crosshair` is the crosshair, as is plain `crosshair`.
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
