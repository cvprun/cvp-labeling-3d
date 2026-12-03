import {describe, expect, it} from 'vitest';

import {
  DEFAULT_ZOOM_LIMITS,
  perspectiveFitDistance,
  sanitizeZoomLimits,
  zoomLimitDistances,
  zoomPctFromViewHeight,
} from '@/lib/camera-zoom-limits';

describe('sanitizeZoomLimits', () => {
  it('passes valid limits through', () => {
    expect(sanitizeZoomLimits({minPct: 10, maxPct: 500})).toEqual({
      minPct: 10,
      maxPct: 500,
    });
  });

  it('folds out-of-range values into the slider ranges', () => {
    expect(sanitizeZoomLimits({minPct: 0, maxPct: 99999})).toEqual({
      minPct: 1,
      maxPct: 10000,
    });
    expect(sanitizeZoomLimits({minPct: 250, maxPct: 50})).toEqual({
      minPct: 100,
      maxPct: 100,
    });
  });

  it('replaces garbage with the defaults', () => {
    expect(sanitizeZoomLimits(null)).toEqual(DEFAULT_ZOOM_LIMITS);
    expect(sanitizeZoomLimits({minPct: Number.NaN, maxPct: undefined})).toEqual(
      DEFAULT_ZOOM_LIMITS
    );
  });
});

describe('zoomLimitDistances', () => {
  it('reproduces the legacy hardcoded limits with the defaults', () => {
    // 회귀 방지: 기본값은 종전 하드코딩(맞춤 거리의 1/20 ~ 20배,
    // minZoom = 0.05)과 동일해야 한다.
    const z = zoomLimitDistances(10, DEFAULT_ZOOM_LIMITS);
    expect(z.minDistance).toBeCloseTo(0.5, 9);
    expect(z.maxDistance).toBeCloseTo(200, 9);
    expect(z.minZoom).toBeCloseTo(0.05, 9);
    expect(z.maxZoom).toBeCloseTo(20, 9);
  });

  it('maps percentages to fit-relative distances', () => {
    // 최소 10% → 맞춤 거리의 10배까지 축소, 최대 1000% → 1/10 까지 확대.
    const z = zoomLimitDistances(4, {minPct: 10, maxPct: 1000});
    expect(z.minDistance).toBeCloseTo(0.4, 9);
    expect(z.maxDistance).toBeCloseTo(40, 9);
    expect(z.minZoom).toBeCloseTo(0.1, 9);
    expect(z.maxZoom).toBeCloseTo(10, 9);
  });

  it('falls back to distance 1 for degenerate clouds', () => {
    const z = zoomLimitDistances(0);
    expect(z.maxDistance).toBeCloseTo(20, 9);
    const zNan = zoomLimitDistances(Number.NaN);
    expect(zNan.maxDistance).toBeCloseTo(20, 9);
  });
});

describe('perspectiveFitDistance', () => {
  it('frames a radius-r cloud from r / tan(fov/2)', () => {
    // 60° 시야각: 반경 1 을 약 1.732 에서 담는다.
    expect(perspectiveFitDistance(1, 60)).toBeCloseTo(1.7320508, 6);
    expect(perspectiveFitDistance(4, 90)).toBeCloseTo(4, 9);
  });

  it('falls back to radius 1 for degenerate clouds', () => {
    expect(perspectiveFitDistance(0, 60)).toBeCloseTo(1.7320508, 6);
    expect(perspectiveFitDistance(Number.NaN, 60)).toBeCloseTo(1.7320508, 6);
  });
});

describe('zoomPctFromViewHeight', () => {
  it('calls the fit framing 100%', () => {
    expect(zoomPctFromViewHeight(5, 10)).toBeCloseTo(100, 9);
  });

  it('doubles when half the height is visible', () => {
    expect(zoomPctFromViewHeight(5, 5)).toBeCloseTo(200, 9);
    expect(zoomPctFromViewHeight(5, 40)).toBeCloseTo(25, 9);
  });

  it('reports 100% for a degenerate view height', () => {
    expect(zoomPctFromViewHeight(5, 0)).toBe(100);
    expect(zoomPctFromViewHeight(5, Number.NaN)).toBe(100);
  });

  it('round-trips the perspective fit distance to 100%', () => {
    // 맞춤 거리에서의 뷰 높이 = 2 * dist * tan(fov/2) = 2r 이어야 한다.
    const r = 7;
    const dist = perspectiveFitDistance(r, 60);
    const height = 2 * dist * Math.tan((60 * Math.PI) / 360);
    expect(zoomPctFromViewHeight(r, height)).toBeCloseTo(100, 9);
  });
});
