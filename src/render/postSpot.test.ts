import {describe, expect, it} from 'vitest';
import {addPost, postAt, postSpot, type Post, type Posts} from './postSpot.ts';

const post: Post = {
  x: 10,
  y: 20,
  side: 1,
  facing: 0,
  floor: 2,
  turn: 0,
  worker: 7,
  marks: [{x: 0.1, y: 0, z: 0.35, heading: Math.PI, work: 0, seconds: 10}],
};

describe('postSpot', () => {
  it('stands the worker inside the footprint, by the mark', () => {
    const spot = postSpot(post, 0, true);
    expect(spot.x).toBeCloseTo(10.6);
    expect(spot.y).toBeCloseTo(20.85);
    expect(spot.floor).toBe(2);
    expect(spot.heading).toBeCloseTo(Math.PI);
  });

  it('turns the mark with the model', () => {
    const spot = postSpot({...post, turn: Math.PI}, 0, true);
    expect(spot.x).toBeCloseTo(10.4);
    expect(spot.y).toBeCloseTo(20.15);
  });

  it('goes round its places while there is work', () => {
    const round = {
      ...post,
      marks: [
        post.marks[0]!,
        {x: -0.2, y: 0.1, z: 0, heading: 0, work: 1, seconds: 5},
      ],
    };
    const at = (s: number) => postSpot(round, s, true).work;
    const seen = Array.from({length: 30}, (_, s) => at(s + 0.5));
    expect(seen.filter(work => work === 1)).toHaveLength(10);
    expect(seen.slice(0, 15)).toEqual(seen.slice(15));
    for (let s = 0; s < 15; s++) expect(postSpot(round, s, false).work).toBe(0);
  });

  it('finds the post by the door tile and the worker’s trade', () => {
    const posts: Posts = new Map();
    addPost(posts, post);
    // The door tile of a south-facing 1x1 at (10, 20) is (10, 21).
    expect(postAt(posts, 10.5, 21.5, 7)).toBe(post);
    expect(postAt(posts, 10.5, 21.5, 8)).toBeNull();
    expect(postAt(posts, 11.5, 21.5, 7)).toBeNull();
  });
});
