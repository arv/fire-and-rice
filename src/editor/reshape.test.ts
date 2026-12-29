import {describe, expect, it} from 'vitest';
import {tileIdx} from '../shared/grid.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import {asymmetry} from './analysis.ts';
import {applyBrush} from './brush.ts';
import {
  createBlankMap,
  createGeneratedMap,
  validateForPlay,
} from './editorMap.ts';
import {EditorHistory} from './history.ts';
import {copyToAllSeats, setSeats, shapeToTerrain} from './reshape.ts';
import {rotateStart} from './symmetry.ts';

const PLAIN = {folds: 1, radius: 5};

describe('copyToAllSeats', () => {
  it('makes a map painted on one side exactly symmetric, for 2 and 4', () => {
    for (const players of [2, 4]) {
      for (let seat = 0; seat < players; seat++) {
        const state = createGeneratedMap({size: 112, players, seed: 3});
        const s = state.starts[seat]!;
        applyBrush(
          state,
          {kind: 'terrain', terrain: Terrain.water},
          s.x + 14,
          s.y + 2,
          PLAIN,
        );
        applyBrush(state, {kind: 'height', dir: 1}, s.x - 8, s.y + 9, PLAIN);
        expect(asymmetry(state)).toBeGreaterThan(0);
        const kept =
          state.map.terrain[tileIdx(s.x + 14, s.y + 2, state.map.size)];
        const changed = copyToAllSeats(state, seat);
        expect(changed.length).toBeGreaterThan(0);
        expect(asymmetry(state), `${players} from ${seat}`).toBe(0);
        // The seat copied from keeps its own ground and start.
        expect(state.starts[seat]).toEqual(s);
        expect(
          state.map.terrain[tileIdx(s.x + 14, s.y + 2, state.map.size)],
        ).toBe(kept);
        // Copying again changes nothing.
        expect(copyToAllSeats(state, seat)).toEqual([]);
      }
    }
  });

  it('comes close for three seats and leaves them able to play', () => {
    const state = createBlankMap({size: 112, players: 3});
    const s = state.starts[0]!;
    applyBrush(
      state,
      {kind: 'node', node: Node.tree},
      s.x + 12,
      s.y + 8,
      PLAIN,
    );
    copyToAllSeats(state, 0);
    expect(asymmetry(state)).toBeLessThan(0.02);
    expect(validateForPlay(state)).toEqual([]);
  });

  it('keeps walkability in step', () => {
    const state = createBlankMap({size: 64, players: 2});
    const s = state.starts[0]!;
    applyBrush(
      state,
      {kind: 'terrain', terrain: Terrain.water},
      s.x + 12,
      s.y,
      PLAIN,
    );
    copyToAllSeats(state, 0);
    const other = state.starts[1]!;
    expect(
      state.map.blocked[tileIdx(other.x - 10, other.y + 2, state.map.size)],
    ).toBe(1);
  });

  it('does nothing for one seat', () => {
    expect(copyToAllSeats(createBlankMap({size: 64, players: 1}), 0)).toEqual(
      [],
    );
  });
});

describe('setSeats', () => {
  it('keeps seat 1 and puts the others at its turns', () => {
    const state = createBlankMap({size: 112, players: 2});
    const first = {...state.starts[0]!};
    setSeats(state, 4);
    expect(state.players).toBe(4);
    expect(state.starts[0]).toEqual(first);
    // Seat 2 faces seat 1 across the middle, as on a generated map.
    expect(state.starts[1]).toEqual(rotateStart(first, state.map.size, 2, 4));
    expect(validateForPlay(state)).toEqual([]);
    setSeats(state, 1);
    expect(state.starts).toEqual([first]);
  });

  it('uses the usual spots when the turns would crowd a middle start', () => {
    const state = createBlankMap({size: 64, players: 1});
    setSeats(state, 3);
    expect(state.starts).toHaveLength(3);
    expect(validateForPlay(state)).toEqual([]);
  });

  it('is undone with its starts', () => {
    const state = createBlankMap({size: 112, players: 2});
    const before = structuredClone(state.starts);
    const history = new EditorHistory();
    history.record(state);
    setSeats(state, 4);
    history.undo(state);
    expect(state.players).toBe(2);
    expect(state.starts).toEqual(before);
    history.redo(state);
    expect(state.players).toBe(4);
  });
});

describe('shapeToTerrain', () => {
  it('raises painted mountains, and keeps a symmetric map symmetric', () => {
    const state = createBlankMap({size: 112, players: 2});
    applyBrush(state, {kind: 'terrain', terrain: Terrain.mountain}, 100, 78, {
      folds: 2,
      radius: 8,
    });
    const i = tileIdx(100, 78, state.map.size);
    const painted = state.map.height[i]!;
    expect(shapeToTerrain(state).length).toBeGreaterThan(0);
    expect(state.map.height[i]).toBeGreaterThan(painted);
    expect(asymmetry(state)).toBe(0);
  });

  it('evens the hills of a generated map, and leaves its low ground', () => {
    const state = createGeneratedMap({size: 112, players: 2, seed: 5});
    const {terrain} = state.map;
    const changed = shapeToTerrain(state);
    expect(changed.length).toBeGreaterThan(0);
    const low = changed.filter(
      i => terrain[i] !== Terrain.hillside && terrain[i] !== Terrain.mountain,
    );
    expect(low).toEqual([]);
    expect(asymmetry(state)).toBe(0);
    expect(shapeToTerrain(state)).toEqual([]);
  });
});
