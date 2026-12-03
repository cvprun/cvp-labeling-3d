import {describe, expect, it} from 'vitest';

import {dimensionValue} from '@/lib/dimension-geometry';
import {
  AUTO_DIMENSION_PREFIX,
  cuboidAutoDimensions,
  DEFAULT_RENDER_STYLE,
  styleForRadius,
} from '@/lib/dimension-render';
import type {CuboidGeometry} from '@/types/dataset';

// three.js 객체 조립(buildDimensionObject)은 WebGL 컨텍스트가 필요해 여기서
// 다루지 않는다. 이 파일은 three.js 없이 검증 가능한 크기 계산만 고정한다.
describe('styleForRadius', () => {
  it('scales every size with the cloud radius', () => {
    const small = styleForRadius(1, DEFAULT_RENDER_STYLE);
    const large = styleForRadius(10, DEFAULT_RENDER_STYLE);
    expect(large.gap).toBeCloseTo(small.gap * 10, 12);
    expect(large.overshoot).toBeCloseTo(small.overshoot * 10, 12);
    expect(large.arrowSize).toBeCloseTo(small.arrowSize * 10, 12);
    expect(large.textSize).toBeCloseTo(small.textSize * 10, 12);
  });

  it('applies the arrow and text multipliers independently', () => {
    const base = styleForRadius(4, DEFAULT_RENDER_STYLE);
    const scaled = styleForRadius(4, {
      ...DEFAULT_RENDER_STYLE,
      arrowSize: 2,
      textSize: 3,
    });
    expect(scaled.arrowSize).toBeCloseTo(base.arrowSize * 2, 12);
    expect(scaled.textSize).toBeCloseTo(base.textSize * 3, 12);
    // 배율이 없는 항목은 그대로여야 한다.
    expect(scaled.gap).toBeCloseTo(base.gap, 12);
    expect(scaled.overshoot).toBeCloseTo(base.overshoot, 12);
  });

  it('keeps a usable floor for a degenerate cloud radius', () => {
    // 반경이 0이거나 음수여도 0 크기 화살촉·텍스트가 나오면 안 된다.
    for (const radius of [0, -5]) {
      const style = styleForRadius(radius, DEFAULT_RENDER_STYLE);
      expect(style.gap).toBeGreaterThan(0);
      expect(style.overshoot).toBeGreaterThan(0);
      expect(style.arrowSize).toBeGreaterThan(0);
      expect(style.textSize).toBeGreaterThan(0);
    }
  });

  it('defaults to plane-aligned text with a visible line width', () => {
    expect(DEFAULT_RENDER_STYLE.textMode).toBe('plane');
    expect(DEFAULT_RENDER_STYLE.lineWidth).toBeGreaterThan(0);
    // 기본은 클라우드에 가려지지 않게 항상 앞에 그린다.
    expect(DEFAULT_RENDER_STYLE.depthTest).toBe(false);
  });
});

describe('cuboidAutoDimensions', () => {
  const box: CuboidGeometry = {
    position: [0, 0, 0],
    dimensions: [4, 2, 6],
    rotation: [0, 0, 0],
  };

  it('derives one dimension per box axis', () => {
    const autos = cuboidAutoDimensions(box);
    expect(autos).toHaveLength(3);
    for (const a of autos) {
      expect(a.id.startsWith(AUTO_DIMENSION_PREFIX)).toBe(true);
      expect(a.kind).toBe('aligned');
      // 라벨을 비워 계산된 측정값이 그대로 표시되게 한다.
      expect(a.label).toBeNull();
    }
  });

  it('measures the box extents', () => {
    const [w, h, d] = cuboidAutoDimensions(box).map(a =>
      dimensionValue('aligned', a.geometry)
    );
    expect(w).toBeCloseTo(4, 9);
    expect(h).toBeCloseTo(2, 9);
    expect(d).toBeCloseTo(6, 9);
  });

  it('keeps measuring the same extents after the box is rotated', () => {
    const rotated = cuboidAutoDimensions({...box, rotation: [0.4, 1.1, -0.6]});
    const [w, h, d] = rotated.map(a => dimensionValue('aligned', a.geometry));
    expect(w).toBeCloseTo(4, 9);
    expect(h).toBeCloseTo(2, 9);
    expect(d).toBeCloseTo(6, 9);
  });

  it('follows the box position', () => {
    const moved = cuboidAutoDimensions({...box, position: [10, 0, 0]});
    for (const a of moved) {
      expect(a.geometry.points[0][0]).toBeCloseTo(8, 9);
    }
  });
});
