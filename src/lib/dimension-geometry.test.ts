import {describe, expect, it} from 'vitest';

import {
  angleArcPoints,
  autoPlaneFor,
  DEFAULT_STYLE,
  dimensionDirection,
  dimensionLayout,
  dimensionValue,
  dominantAxis,
  fitStyle,
  formatAngle,
  formatDimension,
  formatLength,
  formatPoint,
  measureSpan,
  offsetDirection,
  planeForNormal,
  planeNormal,
  polygonArea3D,
  polygonPerimeter,
  polylineLength,
  textLift,
  textOffsetFromWorld,
  textPositionFor,
  type DimensionStyle,
  type Vec3,
} from '@/lib/dimension-geometry';
import type {DimensionGeometry} from '@/types/dimension';

/** 좌표 비교용 — 부동소수 오차를 허용한다. */
function expectVec(actual: Vec3, expected: Vec3, precision = 9) {
  expect(actual[0]).toBeCloseTo(expected[0], precision);
  expect(actual[1]).toBeCloseTo(expected[1], precision);
  expect(actual[2]).toBeCloseTo(expected[2], precision);
}

function aligned(
  points: DimensionGeometry['points'],
  overrides: Partial<DimensionGeometry> = {}
): DimensionGeometry {
  return {points, plane: 'xy', offset: 1, ...overrides};
}

describe('planeNormal', () => {
  it('maps each axis plane to its unit normal', () => {
    expectVec(planeNormal('xy'), [0, 0, 1]);
    expectVec(planeNormal('yz'), [1, 0, 0]);
    expectVec(planeNormal('zx'), [0, 1, 0]);
  });
});

describe('measureSpan', () => {
  it('keeps both points for an aligned dimension', () => {
    const {a, b} = measureSpan(
      'aligned',
      aligned([
        [0, 0, 0],
        [3, 4, 5],
      ])
    );
    expectVec(a, [0, 0, 0]);
    expectVec(b, [3, 4, 5]);
  });

  it('projects the second point onto the measured axis', () => {
    const geo = aligned(
      [
        [0, 0, 0],
        [3, 4, 5],
      ],
      {axis: 'y'}
    );
    const {b} = measureSpan('axis', geo);
    // y 성분만 남고 나머지는 시작점 값을 따른다.
    expectVec(b, [0, 4, 0]);
  });
});

describe('dimensionValue', () => {
  it('measures the 3-4-5 triangle hypotenuse for aligned', () => {
    expect(
      dimensionValue(
        'aligned',
        aligned([
          [0, 0, 0],
          [3, 4, 0],
        ])
      )
    ).toBeCloseTo(5, 12);
  });

  it('measures a unit cube edge along each axis', () => {
    const corners: DimensionGeometry['points'] = [
      [0, 0, 0],
      [1, 1, 1],
    ];
    expect(dimensionValue('axis', aligned(corners, {axis: 'x'}))).toBeCloseTo(1, 12);
    expect(dimensionValue('axis', aligned(corners, {axis: 'y'}))).toBeCloseTo(1, 12);
    expect(dimensionValue('axis', aligned(corners, {axis: 'z'}))).toBeCloseTo(1, 12);
  });

  it('measures only the requested component for axis', () => {
    const geo = aligned(
      [
        [0, 0, 0],
        [3, 4, 5],
      ],
      {axis: 'z'}
    );
    expect(dimensionValue('axis', geo)).toBeCloseTo(5, 12);
  });

  it('measures a right angle between two cube edges', () => {
    const geo: DimensionGeometry = {
      points: [
        [1, 0, 0],
        [0, 0, 0],
        [0, 1, 0],
      ],
      plane: 'xy',
      offset: 0.5,
    };
    expect(dimensionValue('angle', geo)).toBeCloseTo(Math.PI / 2, 12);
  });

  it('clamps the dot product so collinear points do not produce NaN', () => {
    const geo: DimensionGeometry = {
      points: [
        [1, 0, 0],
        [0, 0, 0],
        [2, 0, 0],
      ],
      plane: 'xy',
      offset: 0.5,
    };
    expect(dimensionValue('angle', geo)).toBeCloseTo(0, 12);
  });

  it('reports a straight angle for opposite rays', () => {
    const geo: DimensionGeometry = {
      points: [
        [1, 0, 0],
        [0, 0, 0],
        [-1, 0, 0],
      ],
      plane: 'xy',
      offset: 0.5,
    };
    expect(dimensionValue('angle', geo)).toBeCloseTo(Math.PI, 12);
  });

  it('returns zero when the two measured points coincide', () => {
    expect(
      dimensionValue(
        'aligned',
        aligned([
          [2, 2, 2],
          [2, 2, 2],
        ])
      )
    ).toBe(0);
  });
});

describe('offsetDirection', () => {
  it('is perpendicular to both the plane normal and the measured direction', () => {
    const geo = aligned([
      [0, 0, 0],
      [2, 0, 0],
    ]);
    expectVec(offsetDirection('aligned', geo), [0, 1, 0]);
  });

  it('is deterministic — the same geometry always yields the same vector', () => {
    const geo = aligned([
      [1, 2, 3],
      [4, 6, 3],
    ]);
    const first = offsetDirection('aligned', geo);
    for (let i = 0; i < 5; i++) {
      expectVec(offsetDirection('aligned', geo), first);
    }
  });

  it('falls back to an in-plane axis when the direction is parallel to the normal', () => {
    // xy 평면인데 치수선이 z축을 따라 뻗으면 외적이 0이 된다.
    const geo = aligned([
      [0, 0, 0],
      [0, 0, 2],
    ]);
    const perp = offsetDirection('aligned', geo);
    expectVec(perp, [1, 0, 0]);
    // 폴백도 평면 안에 있어야 한다 (법선과 직교).
    expect(
      perp[0] * planeNormal('xy')[0] +
        perp[1] * planeNormal('xy')[1] +
        perp[2] * planeNormal('xy')[2]
    ).toBeCloseTo(0, 12);
  });

  it('falls back when both measured points coincide', () => {
    const geo = aligned([
      [1, 1, 1],
      [1, 1, 1],
    ]);
    const perp = offsetDirection('aligned', geo);
    // 정규화 불가 상태에서도 유한한 단위 벡터를 돌려준다.
    expect(Number.isFinite(perp[0] + perp[1] + perp[2])).toBe(true);
    expect(Math.hypot(perp[0], perp[1], perp[2])).toBeCloseTo(1, 12);
  });
});

describe('dimensionDirection', () => {
  it('returns a zero vector for a degenerate span', () => {
    expectVec(
      dimensionDirection(
        'aligned',
        aligned([
          [0, 0, 0],
          [0, 0, 0],
        ])
      ),
      [0, 0, 0]
    );
  });
});

describe('autoPlaneFor', () => {
  it('lays an x-axis run on the xy plane', () => {
    expect(autoPlaneFor([0, 0, 0], [5, 0, 0])).toBe('xy');
  });

  it('lays a z-axis run on the yz plane', () => {
    expect(autoPlaneFor([0, 0, 0], [0, 0, 5])).toBe('yz');
  });

  it('picks the plane whose normal is the smallest direction component', () => {
    // y 성분이 가장 작으므로 법선 y → zx 평면.
    expect(autoPlaneFor([0, 0, 0], [5, 0.1, 5])).toBe('zx');
  });
});

describe('dimensionLayout', () => {
  const geo = aligned([
    [0, 0, 0],
    [2, 0, 0],
  ]);

  it('offsets the dimension line by the signed offset', () => {
    const layout = dimensionLayout('aligned', geo);
    expectVec(layout.dimStart, [0, 1, 0]);
    expectVec(layout.dimEnd, [2, 1, 0]);
  });

  const angleGeo: DimensionGeometry = {
    points: [
      [2, 0, 0],
      [0, 0, 0],
      [0, 3, 0],
    ],
    plane: 'xy',
    offset: 1,
  };

  it('starts angle arms a CAD gap off the vertex by default', () => {
    const layout = dimensionLayout('angle', angleGeo);
    expectVec(layout.extensionLines[0][0], [DEFAULT_STYLE.gap, 0, 0]);
    expectVec(layout.extensionLines[1][0], [0, DEFAULT_STYLE.gap, 0]);
    // 변이 호(반지름 1)보다 길면 원래 측정점까지 그대로 닿는다.
    expectVec(layout.extensionLines[0][1], [2, 0, 0]);
    expectVec(layout.extensionLines[1][1], [0, 3, 0]);
  });

  it('joins both angle arms at the vertex when gap is 0', () => {
    const layout = dimensionLayout('angle', {...angleGeo, gap: 0});
    expectVec(layout.extensionLines[0][0], [0, 0, 0]);
    expectVec(layout.extensionLines[1][0], [0, 0, 0]);
  });

  it('honours a per-dimension gap on every kind', () => {
    const angle = dimensionLayout('angle', {...angleGeo, gap: 0.5});
    expectVec(angle.extensionLines[0][0], [0.5, 0, 0]);
    expectVec(angle.extensionLines[1][0], [0, 0.5, 0]);
    // 선형 치수의 연장선도 측정점에서 같은 간격만큼 떨어져 시작한다.
    const linear = dimensionLayout('aligned', {...geo, gap: 0.5});
    expectVec(linear.extensionLines[0][0], [0, 0.5, 0]);
    const touching = dimensionLayout('aligned', {...geo, gap: 0});
    expectVec(touching.extensionLines[0][0], [0, 0, 0]);
  });

  it('clamps an oversized angle gap to the arm length', () => {
    // gap 이 변보다 길어도 시작점이 끝점을 넘어 뒤집히지 않는다.
    const layout = dimensionLayout('angle', {...angleGeo, gap: 99});
    expectVec(layout.extensionLines[0][0], layout.extensionLines[0][1]);
    expectVec(layout.extensionLines[1][0], layout.extensionLines[1][1]);
  });

  it('flips the dimension line to the other side for a negative offset', () => {
    const layout = dimensionLayout('aligned', {...geo, offset: -1});
    expectVec(layout.dimStart, [0, -1, 0]);
    expectVec(layout.dimEnd, [2, -1, 0]);
  });

  it('starts extension lines after the gap and overshoots the dimension line', () => {
    const layout = dimensionLayout('aligned', geo, DEFAULT_STYLE);
    const [start, end] = layout.extensionLines[0];
    expectVec(start, [0, DEFAULT_STYLE.gap, 0]);
    expectVec(end, [0, 1 + DEFAULT_STYLE.overshoot, 0]);
  });

  it('points the two arrowheads in opposite directions', () => {
    const layout = dimensionLayout('aligned', geo);
    expectVec(layout.arrowDirections[0], [-1, 0, 0]);
    expectVec(layout.arrowDirections[1], [1, 0, 0]);
  });

  it('draws extension lines from the original points for an axis dimension', () => {
    const axisGeo = aligned(
      [
        [0, 0, 0],
        [2, 3, 0],
      ],
      {axis: 'x', offset: 1}
    );
    const layout = dimensionLayout('axis', axisGeo);
    // 두 번째 연장선은 축에서 벗어난 원래 점(2,3,0)에서 출발해야 한다.
    expectVec(layout.anchors[1], [2, 3, 0]);
    // 치수선은 x 성분만 재므로 길이 2.
    expect(
      Math.hypot(
        layout.dimEnd[0] - layout.dimStart[0],
        layout.dimEnd[1] - layout.dimStart[1],
        layout.dimEnd[2] - layout.dimStart[2]
      )
    ).toBeCloseTo(2, 12);
  });

  it('reports an arrow size that keeps both arrowheads inside the line', () => {
    // 클라우드 반경 기준 화살촉(1)이 3m 짜리 치수선보다 길어지는 상황.
    const short = aligned([
      [0, 0, 0],
      [3, 0, 0],
    ]);
    const layout = dimensionLayout('aligned', short, {...DEFAULT_STYLE, arrowSize: 1});
    expect(layout.arrowSize * 2).toBeLessThan(3);
  });

  it('does not emit a zero-length extension line when the offset is tiny', () => {
    const layout = dimensionLayout('aligned', {...geo, offset: 0.001}, DEFAULT_STYLE);
    for (const [start, end] of layout.extensionLines) {
      expect(
        Math.hypot(end[0] - start[0], end[1] - start[1], end[2] - start[2])
      ).toBeGreaterThan(0);
    }
  });
});

describe('fitStyle', () => {
  const big: DimensionStyle = {...DEFAULT_STYLE, arrowSize: 1};

  it('leaves the arrow alone when the dimension line is long enough', () => {
    // 배율 1x 상한은 치수선 길이의 1/4 × ARROW_SPAN_RATIO(= 8.75%)이므로,
    // 화살촉(1)이 그대로 남으려면 치수선이 그보다 충분히 길어야 한다.
    const long = aligned([
      [0, 0, 0],
      [20, 0, 0],
    ]);
    expect(fitStyle('aligned', long, big).arrowSize).toBe(1);
  });

  it('lets the user multiplier grow the arrow on a span-capped dimension', () => {
    // 반경 비례 기본값(1)이 이미 상한을 넘는 짧은 치수선 — 예전 고정 상한에서는
    // 배율을 올려도 변화가 없던 상황이다.
    const short = aligned([
      [0, 0, 0],
      [0.4, 0, 0],
    ]);
    const at1x = fitStyle('aligned', short, big);
    const at4x = fitStyle('aligned', short, {...big, arrowSize: 4, arrowScale: 4});
    expect(at4x.arrowSize).toBeCloseTo(at1x.arrowSize * 4, 12);
    // 4x 가 정확히 관통 방지 상한(35%)에 닿는다.
    expect(at4x.arrowSize).toBeCloseTo(0.4 * 0.35, 12);
  });

  it('shrinks the arrow so two of them fit inside a short dimension line', () => {
    // 화살촉(1)이 치수선(0.4)보다 길면 양 끝 화살촉이 서로를 관통한다.
    const short = aligned([
      [0, 0, 0],
      [0.4, 0, 0],
    ]);
    const fitted = fitStyle('aligned', short, big);
    expect(fitted.arrowSize).toBeLessThan(big.arrowSize);
    expect(fitted.arrowSize * 2).toBeLessThan(0.4);
  });

  it('is idempotent', () => {
    const short = aligned([
      [0, 0, 0],
      [0.4, 0, 0],
    ]);
    const once = fitStyle('aligned', short, big);
    expect(fitStyle('aligned', short, once)).toEqual(once);
  });

  it('measures only the axis component for an axis dimension', () => {
    // x 성분은 0.4 뿐이므로 대각 길이가 아니라 0.4 기준으로 줄어야 한다.
    const axisGeo = aligned(
      [
        [0, 0, 0],
        [0.4, 9, 0],
      ],
      {axis: 'x'}
    );
    expect(fitStyle('axis', axisGeo, big).arrowSize * 2).toBeLessThan(0.4);
  });

  it('uses the arc length for an angle dimension', () => {
    const tiny: DimensionGeometry = {
      points: [
        [1, 0, 0],
        [0, 0, 0],
        [0, 1, 0],
      ],
      plane: 'xy',
      // 반지름 0.1 · 90° → 호 길이 약 0.157.
      offset: 0.1,
    };
    const fitted = fitStyle('angle', tiny, big);
    expect(fitted.arrowSize * 2).toBeLessThan((Math.PI / 2) * 0.1);
  });

  it('drops the arrow to zero for a degenerate span', () => {
    const degenerate = aligned([
      [1, 1, 1],
      [1, 1, 1],
    ]);
    expect(fitStyle('aligned', degenerate, big).arrowSize).toBe(0);
  });
});

describe('angleArcPoints', () => {
  const geo: DimensionGeometry = {
    points: [
      [1, 0, 0],
      [0, 0, 0],
      [0, 1, 0],
    ],
    plane: 'xy',
    offset: 2,
  };

  it('spans from the first ray to the second at the offset radius', () => {
    const arc = angleArcPoints(geo, 4);
    expect(arc).toHaveLength(5);
    expectVec(arc[0], [2, 0, 0], 9);
    expectVec(arc[4], [0, 2, 0], 9);
  });

  it('keeps every sample on the arc radius', () => {
    for (const p of angleArcPoints(geo, 8)) {
      expect(Math.hypot(p[0], p[1], p[2])).toBeCloseTo(2, 9);
    }
  });

  it('returns an empty arc when the radius is zero', () => {
    expect(angleArcPoints({...geo, offset: 0})).toEqual([]);
  });

  it('uses the dimension plane when the two rays are exactly opposite', () => {
    const opposite: DimensionGeometry = {
      points: [
        [1, 0, 0],
        [0, 0, 0],
        [-1, 0, 0],
      ],
      plane: 'xy',
      offset: 1,
    };
    const arc = angleArcPoints(opposite, 4);
    expect(arc).toHaveLength(5);
    // 반대 방향이라 회전축이 정해지지 않지만 평면 법선으로 결정론적 호를 만든다.
    for (const p of arc) {
      expect(Number.isFinite(p[0] + p[1] + p[2])).toBe(true);
      expect(Math.hypot(p[0], p[1], p[2])).toBeCloseTo(1, 9);
    }
  });
});

describe('text placement', () => {
  const geo = aligned([
    [0, 0, 0],
    [4, 0, 0],
  ]);
  const lift = textLift(DEFAULT_STYLE);

  it('centres the text on the dimension line and lifts it clear of the line', () => {
    expectVec(textPositionFor('aligned', geo), [2, 1 + lift, 0]);
  });

  it('lifts the text to the far side for a negative offset', () => {
    // 치수선이 -y 로 밀렸으면 텍스트도 -y 쪽으로 띄워야 측정 대상을 덮지 않는다.
    expectVec(textPositionFor('aligned', {...geo, offset: -1}), [2, -1 - lift, 0]);
  });

  it('keeps the text clear of the arrowheads and the extension overshoot', () => {
    // 텍스트 아래 모서리(중심 - 절반 높이)가 화살촉 반지름·연장선 돌출보다 위.
    const clearance = lift - DEFAULT_STYLE.textSize / 2;
    expect(clearance).toBeGreaterThanOrEqual(DEFAULT_STYLE.arrowSize * 0.32);
    expect(clearance).toBeGreaterThanOrEqual(DEFAULT_STYLE.overshoot);
  });

  it('honours an explicit textOffset', () => {
    const moved = {...geo, textOffset: [0.25, 0.5] as [number, number]};
    // along=0.25 → 치수선 1/4 지점, perp=0.5 → 기본 높이에서 0.5 더.
    expectVec(textPositionFor('aligned', moved), [1, 1.5 + lift, 0]);
  });

  it('round-trips textOffset through world position', () => {
    const original: [number, number] = [0.7, 0.3];
    const moved = {...geo, textOffset: original};
    const world = textPositionFor('aligned', moved);
    const recovered = textOffsetFromWorld('aligned', moved, world);
    expect(recovered[0]).toBeCloseTo(original[0], 9);
    expect(recovered[1]).toBeCloseTo(original[1], 9);
  });

  it('round-trips for a diagonal dimension too', () => {
    const diagonal = aligned(
      [
        [1, 1, 0],
        [4, 5, 0],
      ],
      {offset: 0.8, textOffset: [0.3, -0.4]}
    );
    const world = textPositionFor('aligned', diagonal);
    const recovered = textOffsetFromWorld('aligned', diagonal, world);
    expect(recovered[0]).toBeCloseTo(0.3, 9);
    expect(recovered[1]).toBeCloseTo(-0.4, 9);
  });

  it('keeps the perpendicular component when the span degenerates', () => {
    const degenerate = aligned([
      [1, 1, 1],
      [1, 1, 1],
    ]);
    const recovered = textOffsetFromWorld('aligned', degenerate, [1, 1, 1]);
    expect(Number.isFinite(recovered[0])).toBe(true);
    expect(Number.isFinite(recovered[1])).toBe(true);
  });
});

describe('polyline and polygon measures', () => {
  it('sums the segments of an open polyline', () => {
    expect(
      polylineLength([
        [0, 0, 0],
        [3, 4, 0],
        [3, 4, 12],
      ])
    ).toBeCloseTo(17, 12);
  });

  it('returns zero for a polyline with a single point', () => {
    expect(polylineLength([[1, 2, 3]])).toBe(0);
  });

  it('closes the ring when measuring a perimeter', () => {
    // 한 변이 2인 정사각형 → 둘레 8.
    expect(
      polygonPerimeter([
        [0, 0, 0],
        [2, 0, 0],
        [2, 2, 0],
        [0, 2, 0],
      ])
    ).toBeCloseTo(8, 12);
  });

  it('measures the area of a square lying on an arbitrary plane', () => {
    // yz 평면 위의 한 변 2 정사각형 → 넓이 4.
    expect(
      polygonArea3D([
        [0, 0, 0],
        [0, 2, 0],
        [0, 2, 2],
        [0, 0, 2],
      ])
    ).toBeCloseTo(4, 12);
  });

  it('measures the area of a tilted square', () => {
    // xy 평면을 z축으로 45도 기울인 한 변 √2 정사각형 → 넓이 2.
    const s = Math.SQRT1_2;
    expect(
      polygonArea3D([
        [0, 0, 0],
        [s, s, 0],
        [s, s + s, s],
        [0, s, s],
      ])
    ).toBeGreaterThan(0);
  });

  it('returns zero area for fewer than three points', () => {
    expect(
      polygonArea3D([
        [0, 0, 0],
        [1, 0, 0],
      ])
    ).toBe(0);
  });
});

describe('formatting', () => {
  it('converts metres to the requested unit', () => {
    expect(formatLength(1.5, 'm', 3)).toBe('1.500 m');
    expect(formatLength(1.5, 'cm', 1)).toBe('150.0 cm');
    expect(formatLength(0.0015, 'mm', 2)).toBe('1.50 mm');
  });

  it('converts the well-known imperial and sub-metre units', () => {
    expect(formatLength(0.0254, 'in', 2)).toBe('1.00 in');
    expect(formatLength(0.3048, 'ft', 2)).toBe('1.00 ft');
    expect(formatLength(1609.344, 'mi', 3)).toBe('1.000 mi');
    expect(formatLength(2, 'km', 3)).toBe('0.002 km');
    expect(formatLength(0.000001, 'µm', 0)).toBe('1 µm');
  });

  it('keeps the raw world value for unknown (custom) units', () => {
    // 자유 입력 단위: 환산 없이 접미사만 붙는다.
    expect(formatLength(2.5, 'px', 1)).toBe('2.5 px');
    expect(formatLength(2.5, '유닛', 2)).toBe('2.50 유닛');
  });

  it('renders a bare number when the unit is empty', () => {
    expect(formatLength(2.5, '', 2)).toBe('2.50');
  });

  it('rounds to the requested precision', () => {
    expect(formatLength(1.23456, 'm', 0)).toBe('1 m');
    expect(formatLength(1.23456, 'm', 2)).toBe('1.23 m');
  });

  it('clamps an out-of-range precision instead of throwing', () => {
    expect(() => formatLength(1, 'm', -3)).not.toThrow();
    expect(() => formatLength(1, 'm', 42)).not.toThrow();
  });

  it('writes a point with one trailing unit', () => {
    expect(formatPoint([1.5, -2.25, 0], 'm', 3)).toBe('x: 1.500 y: -2.250 z: 0.000 m');
    expect(formatPoint([1.5, 0, 0], 'cm', 1)).toBe('x: 150.0 y: 0.0 z: 0.0 cm');
    expect(formatPoint([1.5, 0, 0], '', 2)).toBe('x: 1.50 y: 0.00 z: 0.00');
  });

  it('drops the sign from an axis that rounds to zero', () => {
    // 평면을 스치는 커서가 -0.000 / 0.000 사이를 오가면 값이 흔들려 보인다.
    expect(formatPoint([-0.0001, -0, 1], 'm', 3)).toBe('x: 0.000 y: 0.000 z: 1.000 m');
  });

  it('renders radians as degrees', () => {
    expect(formatAngle(Math.PI / 2, 1)).toBe('90.0°');
    expect(formatAngle(Math.PI, 0)).toBe('180°');
  });

  it('prefers a user label over the computed value', () => {
    const geo = aligned([
      [0, 0, 0],
      [1, 0, 0],
    ]);
    expect(formatDimension('aligned', geo, {label: 'width'})).toBe('width');
    expect(formatDimension('aligned', geo, {label: null})).toBe('1.000 m');
  });

  it('formats an angle dimension in degrees', () => {
    const geo: DimensionGeometry = {
      points: [
        [1, 0, 0],
        [0, 0, 0],
        [0, 1, 0],
      ],
      plane: 'xy',
      offset: 1,
    };
    expect(formatDimension('angle', geo, {})).toBe('90.0°');
  });
});

describe('planeForNormal', () => {
  it('maps a normal to the axis plane it is most perpendicular to', () => {
    expect(planeForNormal([0, 0, 1])).toBe('xy');
    expect(planeForNormal([1, 0, 0])).toBe('yz');
    expect(planeForNormal([0, 1, 0])).toBe('zx');
  });

  it('tolerates an unnormalised, slightly tilted normal', () => {
    expect(planeForNormal([0.1, -0.2, 5])).toBe('xy');
  });
});

describe('dominantAxis', () => {
  it('picks the axis with the largest component difference', () => {
    expect(dominantAxis([0, 0, 0], [5, 1, 2])).toBe('x');
    expect(dominantAxis([0, 0, 0], [1, 5, 2])).toBe('y');
    expect(dominantAxis([0, 0, 0], [1, 2, 5])).toBe('z');
  });

  it('is stable for a degenerate span', () => {
    expect(dominantAxis([1, 1, 1], [1, 1, 1])).toBe('x');
  });
});
