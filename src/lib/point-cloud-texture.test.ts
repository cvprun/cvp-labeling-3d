import {describe, expect, it} from 'vitest';

import {sampleTextureColors} from '@/lib/point-cloud-texture';

// 2×2 texture; image rows are top-to-bottom:
// top:    red   (255,0,0) | green (0,255,0)
// bottom: blue  (0,0,255) | white (255,255,255)
const IMAGE = {
  data: Uint8ClampedArray.from([
    255,
    0,
    0,
    255,
    0,
    255,
    0,
    255, //
    0,
    0,
    255,
    255,
    255,
    255,
    255,
    255,
  ]),
  width: 2,
  height: 2,
};

describe('sampleTextureColors', () => {
  it('samples with a bottom-left V origin', () => {
    // (0,0) = bottom-left = blue; (1,1) = top-right = green.
    const uv = new Float32Array([0, 0, 1, 1, 0, 1, 1, 0]);
    const colors = sampleTextureColors(uv, IMAGE);
    expect([...colors.slice(0, 3)]).toEqual([0, 0, 1]); // blue
    expect([...colors.slice(3, 6)]).toEqual([0, 1, 0]); // green
    expect([...colors.slice(6, 9)]).toEqual([1, 0, 0]); // red
    expect([...colors.slice(9, 12)]).toEqual([1, 1, 1]); // white
  });

  it('clamps out-of-range UVs and defaults non-finite ones', () => {
    const uv = new Float32Array([-0.5, -0.5, 2, 2, NaN, 0.5]);
    const colors = sampleTextureColors(uv, IMAGE);
    expect([...colors.slice(0, 3)]).toEqual([0, 0, 1]); // clamped to bottom-left
    expect([...colors.slice(3, 6)]).toEqual([0, 1, 0]); // clamped to top-right
    expect([...colors.slice(6, 9)]).toEqual([0.5, 0.5, 0.5]); // fallback gray
  });

  it('handles empty input', () => {
    expect(sampleTextureColors(new Float32Array(0), IMAGE).length).toBe(0);
  });
});
