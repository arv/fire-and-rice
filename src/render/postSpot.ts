/**
 * Where a building's worker is drawn while at its post. The sim keeps the
 * worker on the door tile, out in the street. The view walks it in to the
 * place its design marks (`post` in tools/art/designs/buildings): the kiln's
 * mouth, the anvil, the hall's steps. The sim never hears of it.
 */
import {doorTile, type Facing} from '../sim/footprint.ts';
import type {ProfessionId} from '../sim/ids/types.ts';
import {RAKE_LEAD, type Burn} from './carryOut.ts';

/** A finished building whose worker stands somewhere in it. */
export interface Post {
  /** The footprint's corner, its side, the way its door faces, and the
   * height its model stands at (tiles). */
  x: number;
  y: number;
  side: number;
  facing: Facing;
  floor: number;
  /** Its model's turn about the vertical, as the buildings are drawn. */
  turn: number;
  /** Who works there. */
  worker: ProfessionId;
  /** The places it works at, in turn. */
  marks: readonly WorkMark[];
  /** Of a building whose worker brings a burn's goods out (carryOut.ts). */
  burn?: Burn;
}

/** A place a worker works at, in tiles about the middle of the model and
 * above its floor, and the way it faces as the view turns people. */
export interface WorkMark {
  x: number;
  y: number;
  z: number;
  heading: number;
  /** Which of its trade's motions it makes there, from 0. */
  work: number;
  /** How long it stays before the next. */
  seconds: number;
}

export interface PostSpot {
  x: number;
  y: number;
  /** The height the worker stands at, in tiles. */
  floor: number;
  heading: number;
  /** Which of its trade's motions it makes there, from 0. */
  work: number;
}

const key = (x: number, y: number): number => y * 65536 + x;

/** The posts by their door tile. */
export type Posts = Map<number, Post>;

export function addPost(posts: Posts, post: Post): void {
  const door = doorTile(post, post.facing);
  posts.set(key(door.x, door.y), post);
}

/** The post of the building whose door tile holds (x, y), if the worker's
 * trade is the one it is staffed with. */
export function postAt(
  posts: Posts,
  x: number,
  y: number,
  profession: ProfessionId,
): Post | null {
  const post = posts.get(key(Math.floor(x), Math.floor(y)));
  return post && post.worker === profession ? post : null;
}

/** The mark of its round a worker is at after `seconds`. Each building is at a
 * moment of its own, so that neighbours are not in step. */
function markAt(post: Post, seconds: number): WorkMark {
  const {marks} = post;
  if (marks.length === 1) return marks[0]!;
  const round = marks.reduce((sum, mark) => sum + mark.seconds, 0);
  let s = (seconds + post.x * 7.3 + post.y * 3.1) % round;
  for (const mark of marks) {
    if (s < mark.seconds) return mark;
    s -= mark.seconds;
  }
  return marks[0]!;
}

/** Where its worker stands, `seconds` into the game's time, at `tick`; at
 * the first of its places if it has nothing to do. */
export function postSpot(
  post: Post,
  seconds: number,
  working: boolean,
  tick = 0,
): PostSpot {
  // At the end of a burn its worker rakes the mouth out: the first of its
  // places.
  const raking = post.burn?.rakes
    ? tick >= post.burn.endsAt - RAKE_LEAD
    : false;
  const mark = working && !raking ? markAt(post, seconds) : post.marks[0]!;
  const c = Math.cos(post.turn);
  const n = Math.sin(post.turn);
  const {x: mx, z: mz, heading} = mark;
  const half = post.side / 2;
  return {
    x: post.x + half + mx * c + mz * n,
    y: post.y + half + mz * c - mx * n,
    floor: post.floor + mark.y,
    heading: heading + post.turn,
    work: mark.work,
  };
}
