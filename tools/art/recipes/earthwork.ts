/**
 * What stands on a field while it is dug: pegs and string where the work is
 * marked out, and the diggers' things. A field is made by moving earth, so
 * it has no scaffold; each design with one says how it looks stage by stage
 * (`dug` in types.ts) and builds those stages from these.
 */
import type {Outline, Point} from '../lib/outline.ts';
import {block, piece, pole} from './kit.ts';
import type {Part} from './types.ts';

/** How far a peg stands out of the ground, and where the string is tied. */
const PEG = 0.42;
const STRING = 0.34;

/** A peg driven in at a place, leaning a little as a hand drives it. */
function peg([x, z]: Point, k: number): Part {
  const lean = ((k * 37) % 7) / 7 - 0.5;
  return pole(
    [x, -0.2, z],
    [x + lean * 0.07, PEG, z + (0.5 - Math.abs(lean)) * 0.07],
    0.05,
    'cutwood',
    'box',
  );
}

/** Pegs along a line about `every` metres apart, a string from each to the
 * next: round a plot if `closed`. */
export function pegged(line: Outline, every: number, closed = true): Part[] {
  const marks: Point[] = [line[0]!];
  let since = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1]!;
    const [bx, bz] = line[i]!;
    since += Math.hypot(bx - ax, bz - az);
    if (since >= every) {
      marks.push(line[i]!);
      since = 0;
    }
  }
  // Not one right beside the first, where a closed line comes round.
  const [fx, fz] = line[0]!;
  const [lx, lz] = line.at(-1)!;
  const round = since + Math.hypot(fx - lx, fz - lz);
  if (closed && marks.length > 3 && round < every / 2) marks.pop();
  if (!closed && marks.at(-1) !== line.at(-1)) marks.push(line.at(-1)!);
  const parts: Part[] = marks.map(peg);
  const spans = closed ? marks.length : marks.length - 1;
  for (let i = 0; i < spans; i++) {
    const [ax, az] = marks[i]!;
    const [bx, bz] = marks[(i + 1) % marks.length]!;
    parts.push(pole([ax, STRING, az], [bx, STRING, bz], 0.025, 'cloth', 'box'));
  }
  return parts;
}

/** Where the digging is going on: a heap of turned earth with a spade stood
 * in it, and baskets to carry the earth off in, one of them full. */
export function digging(x: number, z: number, turn = 0): Part[] {
  const radians = (turn * Math.PI) / 180;
  const at = (
    east: number,
    south: number,
    y = 0,
  ): readonly [number, number, number] => [
    x + Math.cos(radians) * east + Math.sin(radians) * south,
    y,
    z - Math.sin(radians) * east + Math.cos(radians) * south,
  ];
  return [
    block('dome', 'earth', at(0, 0, -0.03), [1.1, 0.34, 0.8], turn + 20),
    block('dome', 'mud', at(0.5, 0.35, -0.03), [0.6, 0.2, 0.5], turn),
    {
      ...piece('SM_Gen_Wep_Spade_01', at(-0.1, 0.05, 0.16), turn + 30),
      tilt: [8, -6],
    },
    piece('SM_Prop_Basket_01', at(-0.85, 0.35), turn + 40, 0.75),
    piece('SM_Prop_Basket_01', at(0.95, -0.4), turn + 150, 0.75),
    block('dome', 'earth', at(0.95, -0.4, 0.42), [0.34, 0.12, 0.34]),
  ];
}
