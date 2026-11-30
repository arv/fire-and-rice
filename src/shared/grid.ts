/**
 * The playable side when nothing says otherwise. A generated map's default
 * goes by its seats: 112, 128 or 144 for 2, 3 or 4 (sim/defs/mapGen.ts).
 * The live sizes are per-game data — `map.size` is the full grid, `map.play`
 * the playable square centred in it.
 */
export const DEFAULT_MAP_SIZE = 112;
/** Floor: below this the generator's home spots no longer fit. */
export const MIN_MAP_SIZE = 64;
/** Ceiling: four players' maps. It sizes the path scratch, the command
 * screen's coordinates and the wire's size check. */
export const MAX_MAP_SIZE = 144;

/**
 * The grid is larger than the playable area: the ring around the play square
 * is real, editable tiles — scenery (sea, on a generated map) the camera can
 * see but nothing can walk, build or gather on. It is a share of the play
 * side plus a few flat tiles, enough to fill the frame at full zoom-out.
 */
const MARGIN_SLOPE = 0.2;
const MARGIN_FLAT = 8;

/**
 * The ring, in tiles, rounded UP to a whole number of texture repeats.
 *
 * Four, because that is a whole number of repeats and not merely a whole
 * number of tiles: the ground detail texture repeats every four, measured
 * from the play square's corner on the fine mesh and from the grid's on
 * the margin mesh (render/groundTexture.ts). An offset between those
 * corners that is not a multiple of four puts the two out of phase along
 * the boundary, and the seam the meshes work so hard to hide reappears as
 * a step in the speckle.
 *
 * Up rather than to the nearest, now that the target is the overshoot
 * itself rather than a fraction chosen with slack in it: rounding down
 * from a figure that IS the requirement is rounding into the void.
 *
 * marginTargetFor is that unrounded depth, exported so grid.test.ts can
 * pin the rounding's direction without restating the slope and the flat
 * term where they could drift apart from these.
 */
export function marginTargetFor(play: number): number {
  return play * MARGIN_SLOPE + MARGIN_FLAT;
}

export function marginFor(play: number): number {
  return 4 * Math.ceil(marginTargetFor(play) / 4);
}

/** Full grid side for a playable side (play sizes are even by contract). */
export function gridFor(play: number): number {
  return play + 2 * marginFor(play);
}

export function tileCount(size: number): number {
  return size * size;
}

export function tileIdx(x: number, y: number, size: number): number {
  return y * size + x;
}

export function tileX(idx: number, size: number): number {
  return idx % size;
}

export function tileY(idx: number, size: number): number {
  return (idx / size) | 0;
}

export function inBounds(x: number, y: number, size: number): boolean {
  return x >= 0 && y >= 0 && x < size && y < size;
}

/** Chebyshev distance to the nearest map edge. */
export function edgeDist(x: number, y: number, size: number): number {
  return Math.min(x, y, size - 1 - x, size - 1 - y);
}
