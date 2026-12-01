/**
 * Where a building's worker is drawn while at its post. The sim keeps the
 * worker on the door tile, out in the street. The view walks it in to the
 * place its design marks (`post` in tools/art/designs/buildings): the kiln's
 * mouth, the anvil, the hall's steps. The sim never hears of it.
 */
import {doorTile, type Facing} from '../sim/footprint.ts';
import type {ProfessionId} from '../sim/ids/types.ts';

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
  /** The mark, in tiles about the middle of the model, and above its floor. */
  mark: {x: number; y: number; z: number; heading: number};
}

export interface PostSpot {
  x: number;
  y: number;
  /** The height the worker stands at, in tiles. */
  floor: number;
  heading: number;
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

export function postSpot(post: Post): PostSpot {
  const c = Math.cos(post.turn);
  const n = Math.sin(post.turn);
  const {x: mx, z: mz, heading} = post.mark;
  const half = post.side / 2;
  return {
    x: post.x + half + mx * c + mz * n,
    y: post.y + half + mz * c - mx * n,
    floor: post.floor + post.mark.y,
    heading: heading + post.turn,
  };
}

