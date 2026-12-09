/**
 * The minimap's picture: the whole play square from straight above, painted
 * into a pixel buffer. A pure function of what the shell holds.
 *
 * What may show follows the world view's rules, from the view's own fog
 * grids (ViewFog), so the two always agree:
 * - ground never seen is blank, and ground out of sight is dimmed;
 * - the seat's own people and buildings always show;
 * - anyone else's people show only on ground in sight now;
 * - anyone else's building shows once any of its ground has been seen.
 * Where the view draws no fog, neither does this.
 */
import type {BuildingSnap, MapSnapshot} from '../protocol/messages';
import {auxByte, type SlotCopy} from '../protocol/sabLayout';
import type {ViewFog} from '../render/viewApi';
import {tileIdx} from '../shared/grid';
import {SEAT_COLOURS} from '../shared/seatColours';
import {footprintOf, forEachFootprintTile} from '../sim/footprint';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as PathLevel from '../sim/ids/pathLevelEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {Owner} from '../sim/ids/types';
import {playMin} from '../sim/map';

/** Pixels to a tile, along each side. */
export const PIXELS_PER_TILE = 2;

type Rgb = readonly [number, number, number];

function rgb(colour: number): Rgb {
  return [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255];
}

// The ground as the world view shows it on screen, sampled from it by eye.
// These are not render/palette.ts's values: those are what goes into the
// view's light and tone mapping, which brighten them. Retune these when the
// view's ground or light changes.
const GROUND: Readonly<Record<number, Rgb>> = {
  [Terrain.flat]: rgb(0x72922c),
  [Terrain.wetFlat]: rgb(0x528232),
  [Terrain.hillside]: rgb(0xa39640),
  [Terrain.mountain]: rgb(0x9b9064),
  [Terrain.forest]: rgb(0x3d640f),
  [Terrain.water]: rgb(0x33746a),
};
/** Salt water (map.sea), a deeper blue than rivers and lakes. */
const SEA: Rgb = rgb(0x043744);
const NODES: Readonly<Record<number, Rgb>> = {
  [Node.tree]: rgb(0x295009),
  [Node.sapling]: rgb(0x4e7a1e),
  [Node.rock]: rgb(0xbdb8a6),
  [Node.sulfurVent]: rgb(0xd6c441),
  [Node.ironSand]: rgb(0x6e3a28),
  [Node.fish]: rgb(0x8fc3d6),
};
// Paler than on screen would be exact: a trail a pixel or two wide has to be
// picked out.
const PATHS: Readonly<Record<number, Rgb>> = {
  [PathLevel.trail]: rgb(0x96703f),
  [PathLevel.beaten]: rgb(0x96703f),
};

/** Buildings take their owner's colour, and people a paler one, so that a
 * crowd shows against its own roofs. */
const ROOFS = SEAT_COLOURS.map(rgb);
const PEOPLE = ROOFS.map(
  ([r, g, b]) =>
    [(r + 765) >> 2, (g + 765) >> 2, (b + 765) >> 2] as unknown as Rgb,
);

/** What the minimap can lay over its picture: where the natural resources
 * are, or where the seat's carriers crowd (traffic.ts). */
export type MinimapOverlay =
  | {kind: 'resources'}
  | {kind: 'traffic'; heat: Float32Array};

/** The resources overlay's marks, bright against the dimmed ground. */
export const RESOURCES: readonly {
  name: string;
  node: number;
  colour: number;
}[] = [
  {name: 'Trees', node: Node.tree, colour: 0x4fbf3f},
  {name: 'Rock', node: Node.rock, colour: 0xf2f0ea},
  {name: 'Iron sand', node: Node.ironSand, colour: 0xff7a33},
  {name: 'Sulfur', node: Node.sulfurVent, colour: 0xffe93b},
  {name: 'Fish', node: Node.fish, colour: 0x45d5ff},
];
const RESOURCE_MARKS: Readonly<Record<number, Rgb>> = Object.fromEntries(
  RESOURCES.map(r => [r.node, rgb(r.colour)]),
);

/** The traffic overlay's colours, each from the carriers a tile holds on
 * average. Warmer is also lighter, so that they read in order. */
export const HEAT_STEPS: readonly {from: number; colour: number}[] = [
  {from: 0.012, colour: 0x7e3a17},
  {from: 0.04, colour: 0xc4551a},
  {from: 0.12, colour: 0xf08a20},
  {from: 0.3, colour: 0xffc93c},
  {from: 0.7, colour: 0xfff6cf},
];
const HEAT_COLOURS = HEAT_STEPS.map(s => rgb(s.colour));
/** How much of a tile's traffic shows on the tiles beside it: a path one
 * tile wide would be lost at this size. */
const HEAT_SPILL = 0.5;

function heatColour(heat: number): Rgb | undefined {
  let at = HEAT_STEPS.length - 1;
  while (at >= 0 && heat < HEAT_STEPS[at]!.from) at--;
  return HEAT_COLOURS[at];
}

/** Ground under an overlay: grey and dark, so that the marks stand out. */
function under([r, g, b]: Rgb): Rgb {
  const grey = (0.299 * r + 0.587 * g + 0.114 * b) * 0.4;
  return [grey, grey, grey];
}

const DIM_ROOFS = ROOFS.map(
  ([r, g, b]) => [r * 0.55, g * 0.55, b * 0.55] as Rgb,
);

/** Ground nobody has seen: its colour, where a mark has no colour of its
 * own. Unseen ground itself is left clear (paintMinimap). */
export const UNKNOWN: Rgb = rgb(0x090b0e);

export interface MinimapScene {
  map: MapSnapshot;
  viewer: Owner;
  fog: ViewFog | null;
  buildings: Iterable<BuildingSnap>;
  units: SlotCopy;
  overlay?: MinimapOverlay | undefined;
}

/** The side of the picture for a map, in pixels. */
export function minimapSide(map: {play: number}): number {
  return map.play * PIXELS_PER_TILE;
}

/** Remembered ground: greyed and darkened, as the view dims it. */
function remembered([r, g, b]: Rgb): Rgb {
  const grey = 0.299 * r + 0.587 * g + 0.114 * b;
  return [
    (r * 0.55 + grey * 0.45) * 0.52,
    (g * 0.55 + grey * 0.45) * 0.52,
    (b * 0.55 + grey * 0.45) * 0.52,
  ];
}

/** Whether a building may show: the seat's own always, and anyone else's
 * once any of its ground has been seen. */
export function buildingShows(
  b: BuildingSnap,
  map: MapSnapshot,
  fog: ViewFog | null,
  viewer: Owner,
): boolean {
  if (b.owner === viewer || !fog) return true;
  let known = false;
  forEachFootprintTile(footprintOf(b), (x, y) => {
    known ||= fog.explored[tileIdx(x, y, map.size)] === 1;
  });
  return known;
}

/** Whether somebody standing at (x, y) may show: the seat's own always,
 * and anyone else only on ground in sight now. */
export function personShows(
  owner: number,
  x: number,
  y: number,
  map: MapSnapshot,
  fog: ViewFog | null,
  viewer: Owner,
): boolean {
  return (
    owner === viewer ||
    !fog ||
    fog.visible[tileIdx(Math.floor(x), Math.floor(y), map.size)] === 1
  );
}

/** Paint the scene into RGBA pixels, minimapSide() square. */
export function paintMinimap(
  out: Uint8ClampedArray,
  scene: MinimapScene,
): void {
  const {map, fog, viewer, overlay} = scene;
  const side = minimapSide(map);
  const origin = playMin(map);

  /** A square of pixels, clipped to the picture. */
  const fill = (
    px: number,
    py: number,
    size: number,
    colour: Rgb,
    alpha = 255,
  ): void => {
    for (let y = Math.max(0, py); y < Math.min(side, py + size); y++) {
      for (let x = Math.max(0, px); x < Math.min(side, px + size); x++) {
        const o = (y * side + x) * 4;
        out[o] = colour[0];
        out[o + 1] = colour[1];
        out[o + 2] = colour[2];
        out[o + 3] = alpha;
      }
    }
  };
  const fillTile = (x: number, y: number, colour: Rgb, alpha = 255): void => {
    fill(
      (x - origin) * PIXELS_PER_TILE,
      (y - origin) * PIXELS_PER_TILE,
      PIXELS_PER_TILE,
      colour,
      alpha,
    );
  };

  for (let y = origin; y < origin + map.play; y++) {
    for (let x = origin; x < origin + map.play; x++) {
      const i = tileIdx(x, y, map.size);
      if (fog && !fog.explored[i]) {
        // Clear, for the map behind to show through: it tells nothing.
        fillTile(x, y, UNKNOWN, 0);
        continue;
      }
      const terrain = map.terrain[i]!;
      const colour =
        PATHS[map.pathLevel[i]!] ??
        NODES[map.node[i]!] ??
        (terrain === Terrain.water && map.sea[i] ? SEA : GROUND[terrain]) ??
        UNKNOWN;
      const shown = fog && !fog.visible[i] ? remembered(colour) : colour;
      if (!overlay) {
        fillTile(x, y, shown);
        continue;
      }
      let mark: Rgb | undefined;
      if (overlay.kind === 'resources') mark = RESOURCE_MARKS[map.node[i]!];
      else {
        const {heat} = overlay;
        const beside = Math.max(
          heat[i - 1]!,
          heat[i + 1]!,
          heat[i - map.size]!,
          heat[i + map.size]!,
        );
        mark = heatColour(Math.max(heat[i]!, beside * HEAT_SPILL));
      }
      fillTile(x, y, mark ?? under(shown));
    }
  }

  for (const b of scene.buildings) {
    if (!buildingShows(b, map, fog, viewer)) continue;
    const f = footprintOf(b);
    // Under an overlay roofs step back, so that its marks lead.
    const colour = (overlay ? DIM_ROOFS : ROOFS)[b.owner] ?? UNKNOWN;
    forEachFootprintTile(f, (x, y) => fillTile(x, y, colour));
  }

  // People would hide what an overlay is there to show.
  if (overlay) return;
  const {units} = scene;
  for (let i = 0; i < units.count; i++) {
    if (auxByte(units, i, 'hpPct') === 0) continue;
    const owner = auxByte(units, i, 'owner');
    const x = units.xs[i]!;
    const y = units.ys[i]!;
    if (!personShows(owner, x, y, map, fog, viewer)) continue;
    // A mark as wide as a tile, centred where the person stands.
    fill(
      Math.round((x - origin) * PIXELS_PER_TILE) - 1,
      Math.round((y - origin) * PIXELS_PER_TILE) - 1,
      PIXELS_PER_TILE,
      PEOPLE[owner] ?? UNKNOWN,
    );
  }
}

/** The tile under a point given as shares (0..1) across the picture. */
/** Where a point of a picture `side` pixels square, drawn turned clockwise by
 * `turn` radians about its middle and scaled by `scale`, lies on the picture
 * as it was before, as shares of its width and height: `dx` and `dy` are
 * how far the point is right of and below the middle, in pixels. */
export function unturned(
  dx: number,
  dy: number,
  side: number,
  turn: number,
  scale: number,
): {across: number; down: number} {
  // Turned back, anticlockwise on the screen, and grown again.
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const size = side * scale;
  return {
    across: 0.5 + (dx * cos + dy * sin) / size,
    down: 0.5 + (dy * cos - dx * sin) / size,
  };
}

export function tileAt(
  map: {size: number; play: number},
  across: number,
  down: number,
): {x: number; y: number} {
  const within = (share: number): number =>
    playMin(map) + Math.max(0, Math.min(1, share)) * map.play;
  return {x: within(across), y: within(down)};
}
