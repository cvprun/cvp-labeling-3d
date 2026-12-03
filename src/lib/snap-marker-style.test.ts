import {describe, expect, it} from 'vitest';

import {
  parseHexColor,
  SNAP_MARKER_SCREEN_RADIUS_PX,
  snapMarkerColor,
  snapMarkerRadius,
  snapMarkerScreenRadius,
} from '@/lib/snap-marker-style';

describe('parseHexColor', () => {
  it('parses #rrggbb', () => {
    expect(parseHexColor('#2dd4bf')).toBe(0x2dd4bf);
    expect(parseHexColor('#FFFFFF')).toBe(0xffffff);
  });

  it('rejects anything else', () => {
    expect(parseHexColor('#fff')).toBeNull();
    expect(parseHexColor('red')).toBeNull();
    expect(parseHexColor('')).toBeNull();
    expect(parseHexColor('#12345g')).toBeNull();
  });
});

describe('snapMarkerColor', () => {
  it('keeps the per-kind auto colors', () => {
    expect(snapMarkerColor({source: 'cuboid', kind: 'corner'})).toBe(0x38bdf8);
    expect(snapMarkerColor({source: 'cuboid', kind: 'edge'})).toBe(0x4ade80);
    expect(snapMarkerColor({source: 'cuboid', kind: 'face'})).toBe(0xa78bfa);
    expect(snapMarkerColor({source: 'cuboid', kind: 'center'})).toBe(0xa78bfa);
    expect(snapMarkerColor({source: 'vertex'})).toBe(0xf472b6);
    expect(snapMarkerColor({source: 'guide'})).toBe(0x2dd4bf);
    expect(snapMarkerColor({source: 'ground'})).toBe(0xfacc15);
    expect(snapMarkerColor({source: 'cloud'})).toBe(0xfacc15);
  });

  it('a valid single-color override wins for every source', () => {
    const style = {scale: 1, color: '#123456'};
    expect(snapMarkerColor({source: 'cuboid', kind: 'corner'}, style)).toBe(0x123456);
    expect(snapMarkerColor({source: 'vertex'}, style)).toBe(0x123456);
    expect(snapMarkerColor({source: 'guide'}, style)).toBe(0x123456);
  });

  it('falls back to auto colors when the override is malformed', () => {
    const style = {scale: 1, color: 'tomato'};
    expect(snapMarkerColor({source: 'guide'}, style)).toBe(0x2dd4bf);
  });

  it('null override means auto colors', () => {
    expect(snapMarkerColor({source: 'vertex'}, {scale: 2, color: null})).toBe(0xf472b6);
  });
});

describe('snapMarkerRadius', () => {
  it('scales with the cloud radius over a minimum floor', () => {
    expect(snapMarkerRadius(10)).toBeCloseTo(0.12, 9);
    // 아주 작은 클라우드에서도 마커가 보이도록 바닥(0.02)이 깔린다.
    expect(snapMarkerRadius(0.1)).toBeCloseTo(0.02, 9);
    expect(snapMarkerRadius(0)).toBeCloseTo(0.02, 9);
  });

  it('applies the user scale after the floor', () => {
    expect(snapMarkerRadius(10, {scale: 2, color: null})).toBeCloseTo(0.24, 9);
    expect(snapMarkerRadius(0.1, {scale: 0.5, color: null})).toBeCloseTo(0.01, 9);
  });

  it('clamps the scale to the settings range', () => {
    expect(snapMarkerRadius(10, {scale: 100, color: null})).toBeCloseTo(0.48, 9);
    expect(snapMarkerRadius(10, {scale: 0, color: null})).toBeCloseTo(0.03, 9);
    expect(snapMarkerRadius(10, {scale: Number.NaN, color: null})).toBeCloseTo(0.12, 9);
  });
});

describe('snapMarkerScreenRadius', () => {
  // 화면 고정 마커: 확대/축소와 무관하게 픽셀 크기가 유지되어야 하므로
  // 클라우드 반경이 아니라 상수(px)에 배율만 적용된다.
  it('returns the base pixel radius by default', () => {
    expect(snapMarkerScreenRadius()).toBe(SNAP_MARKER_SCREEN_RADIUS_PX);
    expect(snapMarkerScreenRadius(null)).toBe(SNAP_MARKER_SCREEN_RADIUS_PX);
  });

  it('applies and clamps the user scale', () => {
    expect(snapMarkerScreenRadius({scale: 2, color: null})).toBe(
      SNAP_MARKER_SCREEN_RADIUS_PX * 2
    );
    expect(snapMarkerScreenRadius({scale: 100, color: null})).toBe(
      SNAP_MARKER_SCREEN_RADIUS_PX * 4
    );
    expect(snapMarkerScreenRadius({scale: 0, color: null})).toBe(
      SNAP_MARKER_SCREEN_RADIUS_PX * 0.25
    );
    expect(snapMarkerScreenRadius({scale: Number.NaN, color: null})).toBe(
      SNAP_MARKER_SCREEN_RADIUS_PX
    );
  });
});
