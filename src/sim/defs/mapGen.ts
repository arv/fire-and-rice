/**
 * What a generated map is made of (all guesses, to be tuned at playtests).
 * Distances are in tiles. A HOME spot is measured from a seat's headquarters:
 * `forward` towards the middle of the map, `side` across it. Every seat gets
 * the same ones.
 */

/** The playable side of a generated map, by number of seats, when the match
 * names none. A lone player gets the two-seat one. */
export const MAP_SIZE_BY_SEATS: Readonly<Record<number, number>> = {
  1: 80,
  2: 80,
  3: 92,
  4: 100,
};

export interface HomeSpot {
  forward: number;
  side: number;
  radius: number;
}

/** Open, level ground around a headquarters. */
export const CLEARING_RADIUS = 9;
/** Home spots shrink towards the headquarters on maps smaller than this: the
 * smallest standard map, so every standard map has the same home. */
export const HOME_FULL_SIZE = 80;
/** How far a seed may move a home spot. */
export const HOME_JITTER = 2;

/** The wood the first woodcutters work, and a second one further out. */
export const HOME_WOODS: readonly (HomeSpot & {trees: number})[] = [
  {forward: -1, side: -12, radius: 6, trees: 70},
  {forward: 12, side: 6, radius: 5, trees: 50},
];

/** A pond with fish in a wet meadow: the first paddies and fisheries. */
export const HOME_POND = {forward: 1, side: 12, radius: 3.5, meadow: 8.5};
export const HOME_POND_FISH = 5;

export const HOME_ROCKS = {forward: 10, side: -8, radius: 3, nodes: 7};

/** Iron sand in the wet ground by the pond, and a sulfur vent by the rocks:
 * the first of each is a short walk from the headquarters. The massif and
 * the rivers hold the rest (contested). */
export const HOME_IRON_NODES = 4;
export const HOME_SULFUR_NODES = 1;

/** A hill: the quarry's ground, and tea later. */
export const HOME_HILL: HomeSpot = {forward: 11, side: -10, radius: 7};

/** The central massif's radius as a share of the playable side, and the
 * hillside apron around it. */
export const MASSIF_SHARE = 0.085;
export const MASSIF_APRON = 4;
/** Resources by the massif, per seat: contested ground. */
export const MASSIF_SULFUR = 2;
export const MASSIF_ROCKS = 5;
export const MASSIF_IRON = 3;

/** Rivers run from the massif to the sea between neighbouring seats. */
export const RIVER_HALF_WIDTH = 1.4;
/** Wet flat land along a river's banks. */
export const RIVER_BANK = 3.5;
export const RIVER_MEANDER = 4;
/** Fords, as shares of the way from the massif to the coast: a causeway one
 * tile wide straight across the river, drawn as a bridge. */
export const FORDS: readonly number[] = [0.28, 0.72];
/** The longest a ford's causeway may be, in tiles, counting the bank it
 * crosses while the river is still beside it: the longest bridge, stretched
 * as far as the view stretches one, spans no more (render/bridge.ts). */
export const FORD_LONGEST = 6;
/** The shortest: a gap of one tile in a river is a neck of land, not a
 * ford, and is drawn as one. */
export const FORD_SHORTEST = 2;
/** How far along the river from its spot a ford may lie, nearest first: it
 * goes where it is shortest. */
export const FORD_SHIFTS: readonly number[] = [
  0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5,
];
/** Per seat, along the banks and in the water of its rivers. */
export const RIVER_IRON = 6;
export const RIVER_FISH = 6;

/** How far inside the playable square the coastline lies on average, and how
 * far it wanders. */
export const COAST_INSET = 4;
export const COAST_WANDER = 3;
/** Fish stocks in the sea near each seat. */
export const SEA_FISH = 5;

/** Woods away from the homes: share of a seat's open land. */
export const WILD_WOOD_THRESHOLD = 0.68;
export const WILD_WOOD_DENSITY = 0.6;

/** Trees out on the meadow, which a building may stand over: groves where
 * smooth noise passes GROVE_THRESHOLD, a share GROVE_DENSITY of their tiles,
 * and lone trees on a share LONE_TREE of the rest. None within HOME_ROOM of a
 * headquarters. */
export const MEADOW_GROVE_THRESHOLD = 0.74;
export const MEADOW_GROVE_DENSITY = 0.35;
export const MEADOW_LONE_TREE = 0.025;
export const MEADOW_HOME_ROOM = 4;

/** Distance from the middle to each headquarters, as a share of the playable
 * side, by number of seats. */
export const START_DISTANCE: Readonly<Record<number, number>> = {
  2: 0.34,
  3: 0.32,
  4: 0.34,
};

/** Slopes in height per tile, and their ceilings: hillside is gentle enough
 * for most M buildings and too steep for most L ones. */
export const HILL_SLOPE = 0.18;
export const HILL_TOP = 1.1;
export const MOUNTAIN_SLOPE = 0.55;
/** How uneven generated hills and mountains are, as a share of their rise, so
 * that it fades out at their feet; how many tiles the widest swells take; and
 * how many octaves of noise they are made of. Kept to 0.5, no rise can turn
 * into a hollow, even in the middle of four sectors, where the noise adds up
 * (mapGen.ts, `relief`). */
export const RELIEF = 0.5;
export const RELIEF_SCALE = 8;
export const RELIEF_OCTAVES = 3;
/** A gentle shore, by the pond, the rivers and the sea alike: the bed by how
 * far it lies from the bank, in tiles, shallow at the bank and deepening ring
 * by ring (the last holds for the rest); and how far the low land beside it
 * sinks below LAND_HEIGHT, by its distance from the water, so that the meadow
 * runs down into the shallows with no bank. */
export const SHORE_BEDS: readonly number[] = [-0.35, -0.55, -0.7];
export const SHORE_DIP: readonly number[] = [0.05, 0.02];
