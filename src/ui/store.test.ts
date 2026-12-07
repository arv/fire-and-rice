import {describe, expect, it} from 'vitest';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import {portraits, resetMatchState, setPortraits} from './store';

describe('resetMatchState', () => {
  it("drops the last match's pictures of the buildings", () => {
    setPortraits(new Map([[B.woodcutter, 'data:image/png;base64,']]));
    resetMatchState();
    expect(portraits().size).toBe(0);
  });
});
