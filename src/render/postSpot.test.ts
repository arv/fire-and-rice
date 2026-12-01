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
  mark: {x: 0.1, y: 0, z: 0.35, heading: Math.PI},
};

describe('postSpot', () => {
  it('stands the worker inside the footprint, by the mark', () => {
    const spot = postSpot(post);
    expect(spot.x).toBeCloseTo(10.6);
    expect(spot.y).toBeCloseTo(20.85);
    expect(spot.floor).toBe(2);
    expect(spot.heading).toBeCloseTo(Math.PI);
  });

  it('turns the mark with the model', () => {
    const spot = postSpot({...post, turn: Math.PI});
    expect(spot.x).toBeCloseTo(10.4);
    expect(spot.y).toBeCloseTo(20.15);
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
