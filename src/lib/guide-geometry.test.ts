import {describe, expect, it} from 'vitest';

import type {Vec3} from '@/lib/dimension-geometry';
import {
  boundsDiagonal,
  clipLineToBox,
  closestPointOnGuide,
  closestPointOnLine,
  closestPointOnSegment,
  guideDirection,
  guideEndpoints,
  guideGeometryError,
  guideLayout,
  guideOrigin,
  isGuideGeometryValid,
  lineLineClosestPoints,
  type Bounds,
} from '@/lib/guide-geometry';
import type {Guide, GuideGeometry} from '@/types/guide';

/** 좌표 비교용 — 부동소수 오차를 허용한다. */
function expectVec(actual: Vec3, expected: Vec3, precision = 9) {
  expect(actual[0]).toBeCloseTo(expected[0], precision);
  expect(actual[1]).toBeCloseTo(expected[1], precision);
  expect(actual[2]).toBeCloseTo(expected[2], precision);
}

const UNIT: Bounds = {min: [-1, -1, -1], max: [1, 1, 1]};

function guide(
  kind: Guide['kind'],
  geometry: GuideGeometry
): Pick<Guide, 'kind' | 'geometry'> {
  return {kind, geometry};
}

describe('guideOrigin', () => {
  it('returns the first point', () => {
    expectVec(guideOrigin({points: [[1, 2, 3]], axis: 'x'}), [1, 2, 3]);
  });
});

describe('guideDirection', () => {
  it('maps each axis to its unit vector', () => {
    expectVec(guideDirection('axis', {points: [[0, 0, 0]], axis: 'x'}), [1, 0, 0]);
    expectVec(guideDirection('axis', {points: [[0, 0, 0]], axis: 'y'}), [0, 1, 0]);
    expectVec(guideDirection('axis', {points: [[0, 0, 0]], axis: 'z'}), [0, 0, 1]);
  });

  it('normalizes the segment direction', () => {
    expectVec(
      guideDirection('segment', {
        points: [
          [0, 0, 0],
          [0, 3, 4],
        ],
      }),
      [0, 0.6, 0.8]
    );
  });

  it('returns zero for a degenerate segment', () => {
    expectVec(
      guideDirection('segment', {
        points: [
          [1, 1, 1],
          [1, 1, 1],
        ],
      }),
      [0, 0, 0]
    );
  });
});

describe('guideEndpoints', () => {
  it('returns both points for a segment', () => {
    const pts = guideEndpoints(
      guide('segment', {
        points: [
          [0, 0, 0],
          [1, 2, 3],
        ],
      })
    );
    expect(pts).not.toBeNull();
    expectVec(pts![0], [0, 0, 0]);
    expectVec(pts![1], [1, 2, 3]);
  });

  it('returns null for an axis guide (no fixed endpoints)', () => {
    expect(guideEndpoints(guide('axis', {points: [[0, 0, 0]], axis: 'x'}))).toBeNull();
  });
});

describe('clipLineToBox', () => {
  it('clips an axis-aligned line through the origin to the box faces', () => {
    const clipped = clipLineToBox([0, 0, 0], [1, 0, 0], UNIT);
    expect(clipped).not.toBeNull();
    expectVec(clipped![0], [-1, 0, 0]);
    expectVec(clipped![1], [1, 0, 0]);
  });

  it('returns null when a line parallel to an axis lies outside the slab', () => {
    expect(clipLineToBox([5, 5, 5], [1, 0, 0], UNIT)).toBeNull();
  });

  it('returns null when the line misses the box entirely', () => {
    // 대각 방향이지만 박스에서 멀리 떨어진 원점.
    expect(clipLineToBox([10, 10, -10], [1, 0, 0], UNIT)).toBeNull();
  });
});

describe('boundsDiagonal', () => {
  it('measures the box diagonal', () => {
    expect(boundsDiagonal(UNIT)).toBeCloseTo(Math.sqrt(12), 9);
  });
});

describe('closestPointOnLine', () => {
  it('projects a point onto the infinite line', () => {
    expectVec(closestPointOnLine([0, 0, 0], [1, 0, 0], [3, 5, 0]), [3, 0, 0]);
  });

  it('extrapolates beyond the origin (unclamped)', () => {
    expectVec(closestPointOnLine([0, 0, 0], [1, 0, 0], [-4, 2, 0]), [-4, 0, 0]);
  });

  it('returns the origin for a zero direction', () => {
    expectVec(closestPointOnLine([1, 2, 3], [0, 0, 0], [9, 9, 9]), [1, 2, 3]);
  });
});

describe('closestPointOnSegment', () => {
  it('clamps to the near endpoint', () => {
    expectVec(closestPointOnSegment([0, 0, 0], [2, 0, 0], [-5, 1, 0]), [0, 0, 0]);
  });

  it('clamps to the far endpoint', () => {
    expectVec(closestPointOnSegment([0, 0, 0], [2, 0, 0], [9, 1, 0]), [2, 0, 0]);
  });
});

describe('closestPointOnGuide', () => {
  it('is unclamped for an axis guide', () => {
    expectVec(
      closestPointOnGuide(guide('axis', {points: [[0, 0, 0]], axis: 'x'}), [-9, 3, 0]),
      [-9, 0, 0]
    );
  });

  it('is unclamped for an infinite segment', () => {
    expectVec(
      closestPointOnGuide(
        guide('segment', {
          points: [
            [0, 0, 0],
            [1, 0, 0],
          ],
          infinite: true,
        }),
        [9, 2, 0]
      ),
      [9, 0, 0]
    );
  });

  it('clamps a finite segment', () => {
    expectVec(
      closestPointOnGuide(
        guide('segment', {
          points: [
            [0, 0, 0],
            [1, 0, 0],
          ],
        }),
        [9, 2, 0]
      ),
      [1, 0, 0]
    );
  });
});

describe('lineLineClosestPoints', () => {
  it('finds the intersection of two crossing lines', () => {
    const r = lineLineClosestPoints([0, 0, 0], [1, 0, 0], [0, 0, 0], [0, 1, 0]);
    expect(r.parallel).toBe(false);
    expect(r.distance).toBeCloseTo(0, 9);
    expectVec(r.p1, [0, 0, 0]);
    expectVec(r.p2, [0, 0, 0]);
  });

  it('measures the gap between skew lines', () => {
    const r = lineLineClosestPoints([0, 0, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0]);
    expect(r.parallel).toBe(false);
    expect(r.distance).toBeCloseTo(1, 9);
    expectVec(r.p1, [0, 0, 0]);
    expectVec(r.p2, [0, 0, 1]);
  });

  it('flags parallel lines', () => {
    const r = lineLineClosestPoints([0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 0, 0]);
    expect(r.parallel).toBe(true);
    expect(r.distance).toBeCloseTo(1, 9);
  });
});

describe('guideLayout', () => {
  it('clips an axis guide to the bounds', () => {
    const layout = guideLayout(guide('axis', {points: [[0, 0, 0]], axis: 'x'}), UNIT);
    expect(layout).not.toBeNull();
    expectVec(layout!.points[0], [-1, 0, 0]);
    expectVec(layout!.points[1], [1, 0, 0]);
    expectVec(layout!.direction, [1, 0, 0]);
  });

  it('returns the two points for a finite segment', () => {
    const layout = guideLayout(
      guide('segment', {
        points: [
          [0, 0, 0],
          [2, 0, 0],
        ],
      }),
      UNIT
    );
    expect(layout).not.toBeNull();
    expectVec(layout!.points[0], [0, 0, 0]);
    expectVec(layout!.points[1], [2, 0, 0]);
  });

  it('clips an infinite segment', () => {
    const layout = guideLayout(
      guide('segment', {
        points: [
          [0, 0, 0],
          [1, 0, 0],
        ],
        infinite: true,
      }),
      UNIT
    );
    expect(layout).not.toBeNull();
    expectVec(layout!.points[0], [-1, 0, 0]);
    expectVec(layout!.points[1], [1, 0, 0]);
  });

  it('returns null for a degenerate guide', () => {
    expect(
      guideLayout(
        guide('segment', {
          points: [
            [1, 1, 1],
            [1, 1, 1],
          ],
        }),
        UNIT
      )
    ).toBeNull();
  });
});

describe('guideGeometryError / isGuideGeometryValid', () => {
  it('accepts a valid axis guide', () => {
    expect(guideGeometryError('axis', {points: [[0, 0, 0]], axis: 'x'})).toBeNull();
    expect(isGuideGeometryValid('axis', {points: [[0, 0, 0]], axis: 'x'})).toBe(true);
  });

  it('accepts a valid segment guide', () => {
    expect(
      guideGeometryError('segment', {
        points: [
          [0, 0, 0],
          [1, 0, 0],
        ],
        infinite: true,
      })
    ).toBeNull();
  });

  it('rejects a wrong point count', () => {
    expect(
      guideGeometryError('axis', {
        points: [
          [0, 0, 0],
          [1, 0, 0],
        ],
        axis: 'x',
      })
    ).toMatch(/1 point/);
  });

  it('requires axis when kind is axis', () => {
    expect(guideGeometryError('axis', {points: [[0, 0, 0]]})).toMatch(/axis must be/);
  });

  it('rejects axis on a segment guide', () => {
    expect(
      guideGeometryError('segment', {
        points: [
          [0, 0, 0],
          [1, 0, 0],
        ],
        axis: 'x',
      })
    ).toMatch(/only allowed when kind is axis/);
  });

  it('rejects a non-finite coordinate', () => {
    expect(
      guideGeometryError('segment', {
        points: [
          [0, 0, Number.NaN],
          [1, 0, 0],
        ],
      })
    ).toMatch(/\[x, y, z\] numbers/);
  });

  it('rejects a non-boolean infinite', () => {
    expect(
      guideGeometryError('segment', {
        points: [
          [0, 0, 0],
          [1, 0, 0],
        ],
        infinite: 'yes' as unknown as boolean,
      })
    ).toMatch(/infinite must be a boolean/);
  });

  it('rejects infinite on an axis guide', () => {
    expect(
      guideGeometryError('axis', {
        points: [[0, 0, 0]],
        axis: 'x',
        infinite: true,
      })
    ).toMatch(/only allowed when kind is segment/);
  });
});
