import {describe, expect, it} from 'vitest';

import {scalarToRgb, turbo, viridis} from '@/lib/colormap';

const inUnitRange = (rgb: [number, number, number]) => rgb.every(v => v >= 0 && v <= 1);

describe('turbo', () => {
  it('stays within [0, 1] across the domain', () => {
    for (let i = 0; i <= 100; i++) {
      expect(inUnitRange(turbo(i / 100))).toBe(true);
    }
  });

  it('runs blue → red end to end', () => {
    const lo = turbo(0.1);
    const hi = turbo(0.9);
    expect(lo[2]).toBeGreaterThan(lo[0]); // low end is blue-dominant
    expect(hi[0]).toBeGreaterThan(hi[2]); // high end is red-dominant
  });

  it('clamps out-of-range input', () => {
    expect(turbo(-1)).toEqual(turbo(0));
    expect(turbo(2)).toEqual(turbo(1));
  });
});

describe('viridis', () => {
  it('stays within [0, 1] across the domain', () => {
    for (let i = 0; i <= 100; i++) {
      expect(inUnitRange(viridis(i / 100))).toBe(true);
    }
  });

  it('matches the reference endpoints', () => {
    const lo = viridis(0);
    const hi = viridis(1);
    expect(lo[0]).toBeCloseTo(0.267, 2);
    expect(hi[1]).toBeCloseTo(0.906, 2);
  });
});

describe('scalarToRgb', () => {
  it('defaults to turbo and dispatches by name', () => {
    expect(scalarToRgb(0.5)).toEqual(turbo(0.5));
    expect(scalarToRgb(0.5, 'viridis')).toEqual(viridis(0.5));
  });
});
