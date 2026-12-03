import {describe, expect, it} from 'vitest';

import {
  clampMarkerWorldSize,
  MARKER_MAX_RING_PX,
  MARKER_MIN_RING_PX,
} from '@/lib/point-marker';

/**
 * 스프라이트는 텍스처 한 장을 한 변 `worldSize` 인 정사각형에 입히므로, 화면에
 * 보이는 고리 지름은 `한 변(px) × 링 비율`이다. 아래 기대값은 그 역산 — variant
 * 마다 링 비율(dot 0.5 · vertex 0.56 · midpoint 0.4 · reticle 0.58)이 달라 한 변
 * 기준 한계는 서로 다르지만, 눈에 보이는 고리는 모두 6~22px 로 잘린다.
 */
const RING_RATIO = {reticle: 0.58, dot: 0.5, vertex: 0.56, midpoint: 0.4} as const;

/** 잘린 결과를 다시 화면 고리 지름(px)으로 환산한다. */
function ringPx(
  worldSize: number,
  variant: keyof typeof RING_RATIO,
  worldPerPx: number
): number {
  return (
    (clampMarkerWorldSize(worldSize, variant, worldPerPx) / worldPerPx) *
    RING_RATIO[variant]
  );
}

describe('clampMarkerWorldSize', () => {
  it('범위 안이면 월드 크기를 그대로 둔다 — 확대/축소에 따라 크기가 변한다', () => {
    // dot: 한 변 20px → 고리 10px, 상·하한 사이.
    expect(clampMarkerWorldSize(20, 'dot', 1)).toBeCloseTo(20, 9);
    expect(clampMarkerWorldSize(10, 'dot', 0.5)).toBeCloseTo(10, 9);
  });

  it('확대해도 고리가 상한을 넘지 않는다', () => {
    for (const variant of ['reticle', 'dot', 'vertex'] as const) {
      // 화면 1px 이 월드 0.001 뿐인 깊은 확대.
      expect(ringPx(1, variant, 0.001)).toBeCloseTo(MARKER_MAX_RING_PX, 9);
    }
  });

  it('축소해도 고리가 하한 아래로 내려가지 않는다', () => {
    for (const variant of ['reticle', 'dot', 'vertex'] as const) {
      expect(ringPx(1, variant, 1000)).toBeCloseTo(MARKER_MIN_RING_PX, 9);
    }
  });

  it('정점 삽입 핸들은 한계에 걸린 뒤에도 한 단계 작다', () => {
    expect(ringPx(1, 'midpoint', 0.001)).toBeCloseTo(MARKER_MAX_RING_PX * 0.66, 9);
    expect(ringPx(1, 'midpoint', 1000)).toBeCloseTo(MARKER_MIN_RING_PX * 0.66, 9);
  });

  it('잘린 크기는 worldPerPx 에 비례한다 — 화면 크기는 그대로다', () => {
    const a = clampMarkerWorldSize(1e6, 'dot', 1);
    const b = clampMarkerWorldSize(1e6, 'dot', 0.5);
    expect(b).toBeCloseTo(a / 2, 9);
  });

  it('worldPerPx 를 못 구한 프레임(0·음수)에서는 손대지 않는다', () => {
    expect(clampMarkerWorldSize(7, 'dot', 0)).toBe(7);
    expect(clampMarkerWorldSize(7, 'dot', -1)).toBe(7);
  });
});
