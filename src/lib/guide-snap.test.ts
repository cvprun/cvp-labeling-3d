import {describe, expect, it} from 'vitest';

import type {Bounds} from '@/lib/guide-geometry';
import {
  closestPointOnGuidesToCursor,
  guideDiscreteSnaps,
  type SnapGuide,
} from '@/lib/guide-snap';

const UNIT: Bounds = {min: [-1, -1, -1], max: [1, 1, 1]};

/** Orthographic-ish projector: world (x, y) → screen (x*100, -y*100). */
const project = (p: readonly [number, number, number]) => ({
  x: p[0] * 100,
  y: -p[1] * 100,
  inFront: true,
});

function seg(
  id: string,
  a: [number, number, number],
  b: [number, number, number],
  infinite = false
): SnapGuide {
  return {
    id,
    kind: 'segment',
    geometry: {points: [a, b], ...(infinite ? {infinite} : {})},
  };
}
function axis(id: string, p: [number, number, number], a: 'x' | 'y' | 'z'): SnapGuide {
  return {id, kind: 'axis', geometry: {points: [p], axis: a}};
}

function near(
  list: {position: [number, number, number]}[],
  target: [number, number, number]
) {
  return list.some(
    c =>
      Math.hypot(
        c.position[0] - target[0],
        c.position[1] - target[1],
        c.position[2] - target[2]
      ) < 1e-6
  );
}

describe('guideDiscreteSnaps', () => {
  it('emits both endpoints of a segment guide', () => {
    const out = guideDiscreteSnaps([seg('a', [0, 0, 0], [1, 2, 3])], 0.1);
    expect(out).toHaveLength(2);
    expect(near(out, [0, 0, 0])).toBe(true);
    expect(near(out, [1, 2, 3])).toBe(true);
  });

  it('emits no endpoints for an axis guide', () => {
    expect(guideDiscreteSnaps([axis('a', [0, 0, 0], 'x')], 0.1)).toHaveLength(0);
  });

  it('adds an intersection candidate where two guides cross', () => {
    const out = guideDiscreteSnaps(
      [seg('a', [-1, 0, 0], [1, 0, 0]), seg('b', [0, -1, 0], [0, 1, 0])],
      0.1
    );
    // 4 endpoints + 1 intersection at the origin.
    expect(out).toHaveLength(5);
    expect(near(out, [0, 0, 0])).toBe(true);
  });

  it('adds no intersection for parallel guides', () => {
    const out = guideDiscreteSnaps(
      [seg('a', [-1, 0, 0], [1, 0, 0]), seg('b', [-1, 1, 0], [1, 1, 0])],
      0.1
    );
    expect(out).toHaveLength(4); // endpoints only
  });

  it('rejects a skew intersection beyond the tolerance', () => {
    const out = guideDiscreteSnaps(
      [axis('a', [0, 0, 0], 'x'), axis('b', [0, 0, 5], 'y')],
      0.1
    );
    expect(out).toHaveLength(0);
  });

  it('rejects an intersection outside a finite segment extent', () => {
    // Lines cross at x=5, but guide a only spans x∈[-1,1].
    const out = guideDiscreteSnaps(
      [seg('a', [-1, 0, 0], [1, 0, 0]), seg('b', [5, -1, 0], [5, 1, 0])],
      0.1
    );
    expect(near(out, [5, 0, 0])).toBe(false);
  });

  it('accepts an intersection for infinite segments beyond their points', () => {
    const out = guideDiscreteSnaps(
      [seg('a', [-1, 0, 0], [1, 0, 0], true), seg('b', [5, -1, 0], [5, 1, 0], true)],
      0.1
    );
    expect(near(out, [5, 0, 0])).toBe(true);
  });

  it('skips hidden guides', () => {
    const out = guideDiscreteSnaps(
      [{...seg('a', [0, 0, 0], [1, 0, 0]), isHidden: true}],
      0.1
    );
    expect(out).toHaveLength(0);
  });
});

describe('closestPointOnGuidesToCursor', () => {
  it('snaps to the nearest point along a guide line', () => {
    const res = closestPointOnGuidesToCursor(
      [axis('a', [0, 0, 0], 'x')],
      UNIT,
      {x: 50, y: 5},
      project
    );
    expect(res).not.toBeNull();
    expect(res!.candidate.source).toBe('guide');
    expect(res!.candidate.position[0]).toBeCloseTo(0.5, 6);
    expect(res!.candidate.position[1]).toBeCloseTo(0, 6);
    expect(res!.dist).toBeCloseTo(5, 6);
  });

  it('returns null when the cursor is beyond the threshold', () => {
    const res = closestPointOnGuidesToCursor(
      [axis('a', [0, 0, 0], 'x')],
      UNIT,
      {x: 50, y: 40},
      project,
      14
    );
    expect(res).toBeNull();
  });

  it('perspective-corrects the world point so it reprojects at the cursor', () => {
    // 원근 projector: 깊이(w = 10 - z)로 나눠 화면에 투영하고 w 를 함께 준다.
    const persp = (p: readonly [number, number, number]) => {
      const w = 10 - p[2];
      return {x: (p[0] / w) * 1000, y: (-p[1] / w) * 1000, inFront: w > 0, w};
    };
    // 끝점 깊이가 다른 선분: a(w=10) → b(w=2). 화면상 A=(0,0), B=(2000,0).
    const res = closestPointOnGuidesToCursor(
      [seg('s', [0, 0, 0], [4, 0, 8])],
      {min: [-10, -10, -10], max: [10, 10, 10]},
      {x: 1000, y: 0},
      persp
    );
    expect(res).not.toBeNull();
    // 화면 t=0.5 의 원근 보정 월드 s = 0.5*10 / (2 + 0.5*(10-2)) = 5/6.
    expect(res!.candidate.position[0]).toBeCloseTo(10 / 3, 6);
    expect(res!.candidate.position[2]).toBeCloseTo(20 / 3, 6);
    // 스냅된 월드 점이 정확히 커서 아래로 재투영되어야 마커가 어긋나지 않는다.
    expect(persp(res!.candidate.position).x).toBeCloseTo(1000, 6);
  });

  it('skips hidden guides', () => {
    const res = closestPointOnGuidesToCursor(
      [{...axis('a', [0, 0, 0], 'x'), isHidden: true}],
      UNIT,
      {x: 50, y: 0},
      project
    );
    expect(res).toBeNull();
  });
});

describe('closestPointOnGuidesToCursor — endpoint behind the camera', () => {
  // 원근 projector: 카메라 원점, -z 시선, 초점거리 100, 주점 (200, 200).
  // 카메라 뒤(z ≥ 0)의 점은 w < 0 이라 투영이 뒤집힌다 — 실제 원근 카메라와 동일.
  const persp = (p: readonly [number, number, number]) => {
    const w = -p[2];
    return {
      x: 200 + (100 * p[0]) / w,
      y: 200 + (100 * p[1]) / w,
      inFront: w > 0,
      w,
    };
  };
  const BIG: Bounds = {min: [-10, -10, -10], max: [10, 10, 10]};

  it('keeps snapping when one endpoint falls behind the camera', () => {
    // 회귀 방지: 줌인으로 가이드의 클리핑 끝점 하나가 카메라 뒤로 넘어가면
    // 화면에 보이는 선인데도 선위 스냅이 통째로 동작하지 않았다. 니어 클리핑 후에는
    // 커서 아래의 앞쪽 구간에 그대로 스냅되어야 한다.
    const res = closestPointOnGuidesToCursor(
      [seg('s', [-1, 0, -2], [3, 0, 2])],
      BIG,
      {x: 200, y: 200}, // (0, 0, -1) 이 투영되는 화면 좌표
      persp
    );
    expect(res).not.toBeNull();
    expect(res!.dist).toBeCloseTo(0, 3);
    expect(res!.candidate.position[0]).toBeCloseTo(0, 2);
    expect(res!.candidate.position[1]).toBeCloseTo(0, 2);
    expect(res!.candidate.position[2]).toBeCloseTo(-1, 2);
    // 스냅된 월드 점은 정확히 커서 아래로 재투영된다.
    expect(persp(res!.candidate.position).x).toBeCloseTo(200, 3);
  });

  it('still skips a guide entirely behind the camera', () => {
    const res = closestPointOnGuidesToCursor(
      [seg('s', [-1, 0, 1], [1, 0, 2])],
      BIG,
      {x: 200, y: 200},
      persp
    );
    expect(res).toBeNull();
  });

  it('skips the guide when the projector gives no w to clip with', () => {
    // w 가 없으면 니어 평면 위치를 알 수 없다 — 종전처럼 안전하게 건너뛴다.
    const noW = (p: readonly [number, number, number]) => ({
      x: 200 + p[0] * 10,
      y: 200 + p[1] * 10,
      inFront: p[2] < 0,
    });
    const res = closestPointOnGuidesToCursor(
      [seg('s', [-2, 0, -1], [2, 0, 1])],
      BIG,
      {x: 200, y: 200},
      noW
    );
    expect(res).toBeNull();
  });

  it('passes orthographic projections through untouched', () => {
    // 직교 투영은 w 가 항상 1 — 카메라 평면 뒤 점도 화면 좌표가 뒤집히지 않아
    // 클리핑 없이 그대로 스냅한다.
    const ortho = (p: readonly [number, number, number]) => ({
      x: 200 + p[0] * 10,
      y: 200 + p[1] * 10,
      inFront: p[2] < 0,
      w: 1,
    });
    const res = closestPointOnGuidesToCursor(
      [seg('s', [-2, 0, -1], [2, 0, 1])],
      BIG,
      {x: 210, y: 200},
      ortho
    );
    expect(res).not.toBeNull();
    expect(res!.candidate.position[0]).toBeCloseTo(1, 6);
    expect(res!.candidate.position[2]).toBeCloseTo(0.5, 6);
  });
});
