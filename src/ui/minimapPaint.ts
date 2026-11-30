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
// Paler than on screen would be exact: a road a pixel or two wide has to be
// picked out.
const PATHS: Readonly<Record<number, Rgb>> = {
  [PathLevel.trail]: rgb(0x96703f),
  [PathLevel.road]: rgb(0xb5a37c),
};

/** Buildings take their owner's colour, and people a paler one, so that a
 * crowd shows against its own roofs. */
const ROOFS = SEAT_COLOURS.map(rgb);
const PEOPLE = ROOFS.map(
  ([r, g, b]) =>
    [(r + 765) >> 2, (g + 765) >> 2, (b + 765) >> 2] as unknown as Rgb,
);

/** Ground nobody has seen. */
export const UNKNOWN: Rgb = rgb(0x090b0e);

export interface MinimapScene {
  map: MapSnapshot;
  viewer: Owner;
  fog: ViewFog | null;
  buildings: Iterable<BuildingSnap>;
  units: SlotCopy;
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

/** Paint the scene into RGBA pixels, minimapSide() square. */
export function paintMinimap(
  out: Uint8ClampedArray,
  scene: MinimapScene,
): void {
  const {map, fog, viewer} = scene;
  const side = minimapSide(map);
  const origin = playMin(map);

  /** A square of pixels, clipped to the picture. */
  const fill = (px: number, py: number, size: number, colour: Rgb): void => {
    for (let y = Math.max(0, py); y < Math.min(side, py + size); y++) {
      for (let x = Math.max(0, px); x < Math.min(side, px + size); x++) {
        const o = (y * side + x) * 4;
        out[o] = colour[0];
        out[o + 1] = colour[1];
        out[o + 2] = colour[2];
        out[o + 3] = 255;
      }
    }
  };
  const fillTile = (x: number, y: number, colour: Rgb): void => {
    fill(
      (x - origin) * PIXELS_PER_TILE,
      (y - origin) * PIXELS_PER_TILE,
      PIXELS_PER_TILE,
      colour,
    );
  };

  for (let y = origin; y < origin + map.play; y++) {
    for (let x = origin; x < origin + map.play; x++) {
      const i = tileIdx(x, y, map.size);
      if (fog && !fog.explored[i]) {
        fillTile(x, y, UNKNOWN);
        continue;
      }
      const terrain = map.terrain[i]!;
      const colour =
        PATHS[map.pathLevel[i]!] ??
        NODES[map.node[i]!] ??
        (terrain === Terrain.water && map.sea[i] ? SEA : GROUND[terrain]) ??
        UNKNOWN;
      fillTile(x, y, fog && !fog.visible[i] ? remembered(colour) : colour);
    }
  }

  for (const b of scene.buildings) {
    const f = footprintOf(b);
    let known = b.owner === viewer || !fog;
    if (!known) {
      forEachFootprintTile(f, (x, y) => {
        known ||= fog!.explored[tileIdx(x, y, map.size)] === 1;
      });
    }
    if (!known) continue;
    const colour = ROOFS[b.owner] ?? UNKNOWN;
    forEachFootprintTile(f, (x, y) => fillTile(x, y, colour));
  }

  const {units} = scene;
  for (let i = 0; i < units.count; i++) {
    if (auxByte(units, i, 'hpPct') === 0) continue;
    const owner = auxByte(units, i, 'owner');
    const x = units.xs[i]!;
    const y = units.ys[i]!;
    if (
      owner !== viewer &&
      fog &&
      !fog.visible[tileIdx(Math.floor(x), Math.floor(y), map.size)]
    ) {
      continue;
    }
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
export function tileAt(
  map: {size: number; play: number},
  across: number,
  down: number,
): {x: number; y: number} {
  const within = (share: number): number =>
    playMin(map) + Math.max(0, Math.min(1, share)) * map.play;
  return {x: within(across), y: within(down)};
}
