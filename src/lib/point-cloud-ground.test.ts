import {describe, expect, it} from 'vitest';

import {footprintStats} from '@/lib/point-cloud-ground';

/** Build a flat positions array from [x, y, z] triplets. */
function cloud(points: Array<[number, number, number]>): Float32Array {
  return Float32Array.from(points.flat());
}

describe('footprintStats', () => {
  const pts = cloud([
    [0, 0.1, 0],
    [1, 1.5, 1],
    [1, 2.0, 1],
    [9, 9.0, 9],
  ]);

  it('collects the up range inside an X×Z footprint (Y-up)', () => {
    const s = footprintStats(pts, 'y', -0.5, 1.5, -0.5, 1.5);
    expect(s.count).toBe(3);
    expect(s.minUp).toBeCloseTo(0.1);
    expect(s.maxUp).toBeCloseTo(2.0);
  });

  it('accepts bounds in any order', () => {
    const s = footprintStats(pts, 'y', 1.5, -0.5, 1.5, -0.5);
    expect(s.count).toBe(3);
  });

  it('returns count 0 outside the cloud', () => {
    const s = footprintStats(pts, 'y', 100, 101, 100, 101);
    expect(s.count).toBe(0);
    expect(s.minUp).toBeUndefined();
  });

  it('uses X×Y for the Z-up footprint', () => {
    const zpts = cloud([
      [0, 0, 0.5],
      [0, 0, 3.0],
      [5, 5, 1.0],
    ]);
    const s = footprintStats(zpts, 'z', -1, 1, -1, 1);
    expect(s.count).toBe(2);
    expect(s.minUp).toBeCloseTo(0.5);
    expect(s.maxUp).toBeCloseTo(3.0);
  });
});
