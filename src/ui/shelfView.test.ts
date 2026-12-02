import {describe, expect, it} from 'vitest';
import {WORLD_SAVE_VERSION} from '../shared/saveVersion';
import {replayLabel, saveLabel} from './shelfView';

describe('shelf labels', () => {
  it('opens a save from this build', () => {
    expect(saveLabel(WORLD_SAVE_VERSION)).toMatchObject({readable: true});
  });
  it('says in words that a save is older or newer, and refuses to open it', () => {
    const older = saveLabel(WORLD_SAVE_VERSION - 1);
    expect(older.readable).toBe(false);
    expect(older.note).toMatch(/older version of the game/);
    const newer = saveLabel(WORLD_SAVE_VERSION + 1);
    expect(newer.readable).toBe(false);
    expect(newer.note).toMatch(/newer version of the game/);
  });
  it('calls a save whose head names no version damaged', () => {
    expect(saveLabel(undefined)).toMatchObject({
      readable: false,
      note: 'Damaged',
    });
  });
  it('labels replays the same way', () => {
    expect(replayLabel(5, 5).readable).toBe(true);
    expect(replayLabel(4, 5).note).toMatch(/older/);
    expect(replayLabel(6, 5).note).toMatch(/newer/);
    expect(replayLabel(undefined, 5).note).toBe('Damaged');
  });
});
