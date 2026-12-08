import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {
  groundHeightUniforms,
  onFlatGround,
  paintHeights,
} from './groundHeights';

/** A match's ground whose corner is the sea's floor, as a generated map's
 * is: a field drawn there would sink below its shed. */
function seaCornerMap(): THREE.DataTexture {
  const size = 4;
  return paintHeights({size, height: new Float32Array(size * size).fill(-0.7)});
}

describe('onFlatGround', () => {
  it('draws on ground level at 0 wherever groundAt reads', () => {
    const {uGroundH, uGroundSide} = groundHeightUniforms;
    uGroundH.value = seaCornerMap();
    uGroundSide.value = 4;
    const seen = onFlatGround(() => {
      const texture = uGroundH.value!;
      // groundAt clamps to [0, side) and reads the corners round its tile.
      const corners = (uGroundSide.value + 1) ** 2;
      return {
        side: uGroundSide.value,
        width: texture.image.width,
        height: texture.image.height,
        heights: Array.from(
          (texture.image.data as Float32Array).subarray(0, corners),
        ),
      };
    });
    expect(seen).toEqual({side: 1, width: 2, height: 2, heights: [0, 0, 0, 0]});
  });

  it("gives the match's ground back, even when the drawing throws", () => {
    const {uGroundH, uGroundSide} = groundHeightUniforms;
    const match = seaCornerMap();
    uGroundH.value = match;
    uGroundSide.value = 4;
    expect(onFlatGround(() => 'drawn')).toBe('drawn');
    expect([uGroundH.value, uGroundSide.value]).toEqual([match, 4]);
    expect(() =>
      onFlatGround(() => {
        throw new Error('lost context');
      }),
    ).toThrow('lost context');
    expect(uGroundH.value).toBe(match);
    expect(uGroundSide.value).toBe(4);
  });
});
