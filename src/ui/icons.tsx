/**
 * Monochrome line icons, drawn by hand on a 24-unit grid in the text's own
 * colour. No colour emoji and no image assets.
 *
 * Under <BrushIcons> (the match, in its painted scroll look) each is drawn
 * with a brush instead, as one filled shape (brushIcons.ts). Everywhere else
 * (the start menu, the editor, the floating look) they are the lines below.
 */
import {createContext, useContext, type JSX} from 'solid-js';
import {goodDef} from '../sim/defs/goods';
import * as G from '../sim/ids/goodIdEnum.ts';
import type {GoodId} from '../sim/ids/types';
import {BRUSH_GLYPHS, BRUSH_GOODS} from './brushIcons.ts';

/** Path data per good. A `f:` prefix fills the path instead of stroking. */
const GOODS: Readonly<Record<GoodId, readonly string[]>> = {
  // A round log seen end on, lying down.
  [G.log]: [
    'M6 7h11a4 5 0 0 1 0 10H6',
    'M6 7a3.5 5 0 1 0 0 10a3.5 5 0 1 0 0-10',
    'M6 10.5a1 1.5 0 1 0 .1 0',
  ],
  [G.stone]: ['M4 17l2-8 6-3 7 3 2 7-4 3H8z', 'M6 9l6 3 7-3M12 12l-1 8'],
  // Two sticks of charcoal.
  [G.charcoal]: [
    'M3.5 15l9-9 3.5 3.5-9 9z',
    'M12.5 18.5l5-5 3 3-5 5z',
    'M8 10.5l3.5 3.5',
  ],
  [G.ash]: [
    'M3 19h18',
    'M6 19c1-4 3-5 6-6s5 2 6 6',
    'M9 9c-2-2 1-3 0-5M14 10c2-2-1-3 1-5',
  ],
  // A straw rice bale.
  [G.rice]: [
    'M5 9c-2 3-2 6 0 9h14c2-3 2-6 0-9z',
    'M5 9c3-2 11-2 14 0',
    'M9 8v10M15 8v10',
  ],
  [G.straw]: ['M12 21V4M12 21L6 5M12 21l6-16M12 21L3 9M12 21l9-12', 'M8 15h8'],
  [G.fish]: [
    'M3 12c4-6 11-6 14 0-3 6-10 6-14 0z',
    'M17 12l4-4v8z',
    'f:M7 10.4a1.1 1.1 0 1 0 .1 0z',
  ],
  // A heap of grains with a glint.
  [G.ironSand]: [
    'M3 19l9-10 9 10z',
    'f:M11 14h2v2h-2zM8 16h2v2H8zM14 16h2v2h-2z',
    'M17 4v5M14.5 6.5h5',
  ],
  [G.sulfur]: ['M12 3l6 7-6 11-6-11z', 'M6 10h12M12 3v18'],
  // Ingots: one bar for pig iron, a hatched one for steel.
  [G.pigIron]: ['M3 18l3-8h12l3 8z', 'M6 10l2 3h8l2-3'],
  [G.steel]: ['M3 18l3-8h12l3 8z', 'M8 17l4-6M13 17l4-6'],
  [G.axe]: ['M5 21L15 8', 'f:M12 4c4-2 8 1 9 5-3 1-5 3-5 6-4-1-6-5-4-11z'],
  [G.shovel]: ['M19 3l2 2M20 4l-9 9', 'f:M11 11l2 2-1 6-5 2-4-4 2-5z'],
  [G.pick]: ['M6 21L14 9', 'M3 9c5-7 13-7 18 0-5-3-12-3-18 0z'],
  [G.sickle]: ['M6 21l4-6', 'M10 15c9 3 13-6 6-12 3 8-1 11-7 9z'],
  [G.net]: ['M4 5h16l-3 11-5 4-5-4z', 'M8 5l4 15 4-15M5.5 10h13M7 14.5h10'],
  [G.hammer]: ['M5 21l9-11', 'f:M10 5l4-3 8 8-3 4-3-3-3-3z'],
  [G.spear]: ['M3 21L15 9', 'f:M21 3l-2 8-3-1-2-2-1-3z'],
  [G.armour]: ['M8 4l4 3 4-3 4 4-3 3v9H7v-9L4 8z', 'M7 13h10M7 16.5h10'],
  [G.matchlock]: ['M3 17l5-5 3 1L22 5', 'M3 17l3 4 4-6', 'M11 13l1 3'],
  [G.sword]: ['M4 20C12 17 18 11 21 3c-7 4-13 9-15 15z', 'M3 17l5 5'],
  [G.horse]: [
    'M6 21c0-6 2-8 5-10l-5 2-2-3 7-6 1-2 2 3c4 1 6 5 6 10v6',
    'f:M12 8.4a1 1 0 1 0 .1 0z',
  ],
  // A sake flask and cup.
  [G.sake]: [
    'M7 3h4v4c3 2 4 5 4 8 0 3-1 5-1 5H4s-1-2-1-5 1-6 4-8z',
    'M16 15h6l-1.5 5h-3z',
  ],
  [G.saltpetre]: [
    'M5 8h14l-1 12H6z',
    'M5 8l3-4h8l3 4',
    'f:M9 13h2v2H9zM13 15h2v2h-2zM13 11h2v2h-2z',
  ],
  // A powder keg.
  [G.gunpowder]: [
    'M7 5h10c3 4 3 10 0 14H7c-3-4-3-10 0-14z',
    'M5.5 9h13M5.5 15h13',
    'M12 5V3c1-1 3-1 3 1',
  ],
  [G.tea]: [
    'M4 11h14c0 6-3 9-7 9s-7-3-7-9z',
    'M18 12c4-1 4 4-1 4',
    'M9 8c-2-2 1-3 0-5M14 8c-2-2 1-3 0-5',
  ],
  // A coin with a square hole.
  [G.coin]: ['M12 3a9 9 0 1 0 .1 0z', 'M9.5 9.5h5v5h-5z'],
};

/** Everything that is not a good. */
const GLYPHS = {
  food: ['M5 11h14c0 6-3 9-7 9s-7-3-7-9z', 'M7 11c0-6 10-6 10 0'],
  people: [
    'M9 4a3.5 3.5 0 1 0 .1 0z',
    'M2 21c0-5 3-8 7-8s7 3 7 8',
    'M17 6a2.5 2.5 0 1 0 .1 0zM17 13c3 0 5 3 5 7',
  ],
  // A folding fan.
  prestige: ['M12 20L2.5 9c5-6 14-6 19 0z', 'M12 20L7 6M12 20V4.5M12 20l5-14'],
  tier: ['M3 10l9-6 9 6z', 'M6 10v10M18 10v10M3 20h18M10 20v-6h4v6'],
  policy: ['M6 3h12v18l-6-4-6 4z', 'M9 8h6M9 12h6'],
  lock: ['M6 11h12v10H6z', 'M8.5 11V7a3.5 3.5 0 0 1 7 0v4'],
  back: ['M20 12H5M11 5l-7 7 7 7'],
  pause: ['f:M7 5h4v14H7zM13 5h4v14h-4z'],
  play: ['f:M8 5l11 7-11 7z'],
  faster: ['f:M3 6l8 6-8 6zM12 6l8 6-8 6z'],
  fastest: ['f:M2 7l6 5-6 5zM9 7l6 5-6 5zM16 7l6 5-6 5z'],
  menu: ['M4 6h16M4 12h16M4 18h16'],
  upgrade: ['M12 20V5M6 11l6-6 6 6'],
  export: ['M12 4v11M7 10l5 5 5-5', 'M5 20h14'],
  // A storehouse door: the game kept to come back to.
  save: ['M5 4h11l3 3v13H5z', 'M8 4v5h7V4', 'M8 20v-6h8v6'],
  // A turn about the middle, the way a building is turned.
  rotate: ['M19.5 12a7.5 7.5 0 1 1-2.2-5.3', 'M20 4v4h-4'],
  // The match again, from the start.
  replay: ['M4.5 12a7.5 7.5 0 1 0 2.2-5.3', 'M4 4v4h4', 'f:M10 9l5 3-5 3z'],
  demolish: ['M5 7h14M9 7V4h6v3M7 7l1 14h8l1-14M10 11v6M14 11v6'],
  flag: ['M6 21V3', 'f:M6 4h12l-3 4 3 4H6z'],
  home: ['M3 11l9-7 9 7', 'M6 10v10h12V10', 'M10 20v-6h4v6'],
  worker: [
    'M12 4a3.5 3.5 0 1 0 .1 0z',
    'M5 21c0-5 3-8 7-8s7 3 7 8',
    'M6.5 6h11M12 2v2',
  ],
  warning: ['M12 3l10 18H2z', 'M12 9v6', 'f:M11 17h2v2h-2z'],
  check: ['M4 12l5 6L20 6'],
  unchecked: ['M5 5h14v14H5z'],
  typhoon: [
    'M12 9a3 3 0 1 0 .1 0z',
    'M15 12c0-8-7-11-12-8 5-1 7 1 7 5M9 12c0 8 7 11 12 8-5 1-7-1-7-5',
  ],
  rain: [
    'M7 14a4.5 4.5 0 0 1 .5-9 6 6 0 0 1 11 2 3.5 3.5 0 0 1-.5 7z',
    'M8 17l-1.5 4M13 17l-1.5 4M18 17l-1.5 4',
  ],
  soldier: ['M4 20L18 6', 'f:M21 3l-1.5 6.5-5-5z', 'M6 14l4 4'],
  stop: ['f:M6 6h12v12H6z'],
  // An arrow on its way, a loop walked round, and a shield planted.
  move: ['M3 12h14M12 6l6 6-6 6'],
  patrol: [
    'M5 11V9a3 3 0 0 1 3-3h10M15 3l3 3-3 3',
    'M19 13v2a3 3 0 0 1-3 3H6M9 21l-3-3 3-3',
  ],
  // Spears set in a row, and guns going off together.
  wall: ['M4 20L9 4M10 20l5-16M16 20l5-16', 'M3 14h17'],
  volley: ['M3 8h9M3 12h9M3 16h9', 'M15 8l5-2M15 12h6M15 16l5 2'],
  hold: ['M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z', 'M12 7v10'],
  // An arrow out of a house's door: send the soldiers out.
  sendOut: ['M2 11l7-6 7 6', 'M4 10v10h10V10', 'M9 16h12M18 13l3 3-3 3'],
  // The four seasons: blossom, sun, leaf, snow.
  spring: [
    'M12 9a3 3 0 1 0 .1 0z',
    'M12 9c-4-9 4-9 0 0M15 11c8-5 10 3 0 2M14 15c6 7-1 12-2 0M10 15c-6 7-12 1-1-2M9 11C1 7 4 0 10 9',
  ],
  summer: [
    'M12 7a5 5 0 1 0 .1 0z',
    'M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19',
  ],
  autumn: ['M5 19C3 9 10 3 21 3c0 11-6 18-16 16z', 'M3 21L15 9'],
  winter: [
    'M12 2v20M3.5 7l17 10M3.5 17l17-10',
    'M9.5 3.5L12 6l2.5-2.5M9.5 20.5L12 18l2.5 2.5',
  ],
  close: ['M6 6l12 12M18 6L6 18'],
  // A tree and a rock.
  resources: ['M8 3l5 8H3z', 'M8 11v9', 'M12 20l2-6 4-2 4 3-1 5z'],
  // Two ways crossing, with a crowd where they do.
  traffic: [
    'M3 7c8 0 10 10 18 10M3 17c8 0 10-10 18-10',
    'f:M12 8.8a3.2 3.2 0 1 0 .1 0z',
  ],
  // A compass needle, its north half dark: drawn pointing up.
  compass: ['f:M12 2.5l3.6 9.5H8.4z', 'M8.4 12L12 21.5l3.6-9.5'],
  // A doorstep piled with crates.
  full: ['M3 20h18', 'M5 20v-7h6v7M13 20v-7h6v7M9 13V6h6v7'],
  // One load, shared out.
  distribution: [
    'M12 4v5',
    'M12 9L5 16M12 9v7M12 9l7 7',
    'f:M3 16h4v4H3zM10 16h4v4h-4zM17 16h4v4h-4z',
  ],
  statistics: ['M4 4v16h16', 'M7 15l4-5 3 3 6-7'],
  // Two sliders, each with its knob.
  settings: [
    'M4 8h9M17 8h3M4 16h3M11 16h9',
    'M15 6a2 2 0 1 0 .1 0M9 14a2 2 0 1 0 .1 0',
  ],
  // What there is to build: the hammer, as the good is drawn.
  build: GOODS[G.hammer],
  // A band drawn round somebody.
  band: ['M4 9V5h4M16 5h4v4M20 15v4h-4M8 19H4v-4', 'f:M10 10h4v4h-4z'],
  // Four corners pointing out: fill the screen. Pointing in: come back.
  expand: ['M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5'],
  shrink: ['M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5'],
} as const satisfies Record<string, readonly string[]>;

export type GlyphName = keyof typeof GLYPHS;

/** A glyph's path data, for drawing it outside a component (cursorArt.ts). */
export function glyphPaths(name: GlyphName): readonly string[] {
  return GLYPHS[name];
}

/** Whether the icons under it are drawn with a brush. */
const Brushed = createContext<() => boolean>(() => false);

/** Everything inside draws its icons with a brush while `on` says so. */
export function BrushIcons(props: {
  on: () => boolean;
  children: JSX.Element;
}): JSX.Element {
  return <Brushed.Provider value={props.on}>{props.children}</Brushed.Provider>;
}

/**
 * How wide the dark edge under a floating icon is, in the icon's units: a
 * pixel each side at the size the HUD draws them. Drawn by the icon itself,
 * under its strokes, where a stylesheet shows it (float.css): as two more
 * CSS drop-shadows chained on every icon, it cost a MacBook Air more than
 * half the match's frame rate.
 */
const EDGE = 2.4;

function Drawing(props: {
  paths: readonly string[];
  /** The same thing as one filled shape, for the brush. */
  brush: string;
  label?: string;
  class?: string;
}): JSX.Element {
  const brushed = useContext(Brushed);
  return (
    <svg
      viewBox="0 0 24 24"
      class={props.class ? `icon ${props.class}` : 'icon'}
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      role={props.label ? 'img' : undefined}
      aria-label={props.label}
      aria-hidden={props.label ? undefined : 'true'}
    >
      {brushed() ? (
        <>
          <g class="icon-edge" display="none">
            <path d={props.brush} fill="currentColor" stroke-width={EDGE} />
          </g>
          <path d={props.brush} fill="currentColor" stroke="none" />
        </>
      ) : (
        <>
          <g class="icon-edge" display="none">
            {props.paths.map(d =>
              d.startsWith('f:') ? (
                <path d={d.slice(2)} fill="currentColor" stroke-width={EDGE} />
              ) : (
                <path d={d} stroke-width={1.8 + EDGE} />
              ),
            )}
          </g>
          {props.paths.map(d =>
            d.startsWith('f:') ? (
              <path d={d.slice(2)} fill="currentColor" stroke="none" />
            ) : (
              <path d={d} />
            ),
          )}
        </>
      )}
    </svg>
  );
}

export function Glyph(props: {
  name: GlyphName;
  label?: string;
  class?: string;
}): JSX.Element {
  // Keyed on the name, so a changing icon is redrawn.
  return (
    <>
      {((name: GlyphName) => (
        <Drawing
          paths={GLYPHS[name]}
          brush={BRUSH_GLYPHS[name]}
          label={props.label}
          class={props.class}
        />
      ))(props.name)}
    </>
  );
}

export function GoodIcon(props: {good: GoodId; class?: string}): JSX.Element {
  return (
    <Drawing
      paths={GOODS[props.good]}
      brush={BRUSH_GOODS[props.good]}
      label={goodDef(props.good).name}
      class={props.class}
    />
  );
}
