/**
 * CAD 치수선의 순수 기하 계산.
 *
 * three.js 에 의존하지 않는 숫자 계산만 담아 단위 테스트가 가능하게 한다
 * (`point-cloud-ground.ts` 와 같은 규약). 렌더러는 여기서 나온 좌표를 three.js
 * 객체로 옮기기만 한다.
 */

import {
  DEFAULT_TEXT_OFFSET,
  type DimensionAxis,
  type DimensionGeometry,
  type DimensionKind,
  type DimensionPlane,
  type DimensionPoint,
  type DimensionTextOffset,
  type DimensionUnit,
} from '@/types/dimension';

export type Vec3 = readonly [number, number, number];

// ---------------------------------------------------------------------------
// 벡터 유틸 (전부 새 배열을 반환하는 무상태 함수)
// ---------------------------------------------------------------------------

export function sub(a: Vec3, b: Vec3): DimensionPoint {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function add(a: Vec3, b: Vec3): DimensionPoint {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function scale(a: Vec3, s: number): DimensionPoint {
  return [a[0] * s, a[1] * s, a[2] * s];
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: Vec3, b: Vec3): DimensionPoint {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function length(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

/** 길이가 0에 가까우면 [0,0,0] 을 돌려준다 — 호출부가 퇴화를 감지할 수 있게. */
export function normalize(a: Vec3): DimensionPoint {
  const len = length(a);
  if (len < EPSILON) return [0, 0, 0];
  return [a[0] / len, a[1] / len, a[2] / len];
}

/** 퇴화 판정 임계값. 포인트 클라우드 좌표계(미터 단위)를 기준으로 잡았다. */
export const EPSILON = 1e-9;

// ---------------------------------------------------------------------------
// 평면 · 방향
// ---------------------------------------------------------------------------

/** 축 평면의 단위 법선. */
export function planeNormal(plane: DimensionPlane): DimensionPoint {
  switch (plane) {
    case 'xy':
      return [0, 0, 1];
    case 'yz':
      return [1, 0, 0];
    case 'zx':
      return [0, 1, 0];
  }
}

/** 축 이름의 단위 벡터. */
export function axisVector(axis: DimensionAxis): DimensionPoint {
  switch (axis) {
    case 'x':
      return [1, 0, 0];
    case 'y':
      return [0, 1, 0];
    case 'z':
      return [0, 0, 1];
  }
}

/**
 * 치수가 실제로 재는 구간의 끝점.
 *
 * `aligned` 는 두 점을 그대로 쓰고, `axis` 는 두 번째 점을 측정 축에 투영해
 * 해당 성분만 남긴다 (CAD 의 수평·수직 치수).
 */
export function measureSpan(
  kind: DimensionKind,
  geo: DimensionGeometry
): {a: DimensionPoint; b: DimensionPoint} {
  const p0 = geo.points[0];
  const p1 = geo.points[1];
  const a: DimensionPoint = [p0[0], p0[1], p0[2]];
  if (kind === 'axis' && geo.axis) {
    const u = axisVector(geo.axis);
    return {a, b: add(a, scale(u, dot(sub(p1, p0), u)))};
  }
  return {a, b: [p1[0], p1[1], p1[2]]};
}

/** 치수선이 뻗는 방향(단위 벡터). 퇴화 시 [0,0,0]. */
export function dimensionDirection(
  kind: DimensionKind,
  geo: DimensionGeometry
): DimensionPoint {
  const {a, b} = measureSpan(kind, geo);
  return normalize(sub(b, a));
}

/**
 * 치수선을 밀어내는 방향(단위 벡터).
 *
 * 평면 법선 `n` 과 측정 방향 `d` 의 외적으로 정한다. 방향 벡터 자체를 저장하지
 * 않고 매번 같은 규칙으로 계산하므로, 같은 지오메트리는 어느 클라이언트에서
 * 열어도 동일하게 그려진다.
 *
 * `d` 가 `n` 과 평행하면(치수선이 평면에 수직이면) 외적이 0이 된다. 이때는
 * 평면 안의 결정론적인 대체 축을 쓴다.
 */
export function offsetDirection(
  kind: DimensionKind,
  geo: DimensionGeometry
): DimensionPoint {
  const n = planeNormal(geo.plane);
  const d = dimensionDirection(kind, geo);
  const perp = cross(n, d);
  if (length(perp) >= EPSILON) return normalize(perp);

  // 퇴화 폴백: 평면을 이루는 두 축 중 첫 번째를 쓴다. 'xy' → x축, 'yz' → y축,
  // 'zx' → z축. 측정 방향과 무관하게 항상 같은 값이라 재현 가능하다.
  switch (geo.plane) {
    case 'xy':
      return [1, 0, 0];
    case 'yz':
      return [0, 1, 0];
    case 'zx':
      return [0, 0, 1];
  }
}

/**
 * 오일러 각(XYZ 순서)으로 벡터를 회전시킨다. three.js 의 기본 순서와 같아
 * `CuboidGeometry.rotation` 을 그대로 적용할 수 있다.
 */
export function rotateEuler(v: Vec3, rotation: Vec3): DimensionPoint {
  const [rx, ry, rz] = rotation;
  const [cx, sx] = [Math.cos(rx), Math.sin(rx)];
  const [cy, sy] = [Math.cos(ry), Math.sin(ry)];
  const [cz, sz] = [Math.cos(rz), Math.sin(rz)];
  let [x, y, z] = v;
  [y, z] = [y * cx - z * sx, y * sx + z * cx];
  [x, z] = [x * cy + z * sy, -x * sy + z * cy];
  [x, y] = [x * cz - y * sz, x * sz + y * cz];
  return [x, y, z];
}

/** 법선에 가장 가까운 축 평면. 각도 치수처럼 세 점이 평면을 정할 때 쓴다. */
export function planeForNormal(n: Vec3): DimensionPlane {
  const ax = Math.abs(n[0]);
  const ay = Math.abs(n[1]);
  const az = Math.abs(n[2]);
  if (az >= ax && az >= ay) return 'xy';
  return ax >= ay ? 'yz' : 'zx';
}

/** 두 점 사이에서 성분 차가 가장 큰 축. `axis` 치수의 기본 측정 축이 된다. */
export function dominantAxis(a: Vec3, b: Vec3): DimensionAxis {
  const dx = Math.abs(b[0] - a[0]);
  const dy = Math.abs(b[1] - a[1]);
  const dz = Math.abs(b[2] - a[2]);
  if (dx >= dy && dx >= dz) return 'x';
  return dy >= dz ? 'y' : 'z';
}

/**
 * 두 점을 잇는 치수선이 가장 자연스럽게 눕는 축 평면.
 *
 * 방향 성분의 절댓값이 가장 작은 축을 법선으로 고른다 — 그 축이 치수선과 가장
 * 수직에 가까우므로, 남은 두 축이 만드는 평면 위에 치수선이 거의 그대로 눕는다.
 */
export function autoPlaneFor(p0: Vec3, p1: Vec3): DimensionPlane {
  const d = sub(p1, p0);
  const ax = Math.abs(d[0]);
  const ay = Math.abs(d[1]);
  const az = Math.abs(d[2]);
  if (az <= ax && az <= ay) return 'xy';
  if (ax <= ay) return 'yz';
  return 'zx';
}

// ---------------------------------------------------------------------------
// 측정값
// ---------------------------------------------------------------------------

/**
 * 치수가 나타내는 값.
 * `aligned`/`axis` 는 길이(월드 단위), `angle` 은 라디안 각도를 돌려준다.
 */
export function dimensionValue(kind: DimensionKind, geo: DimensionGeometry): number {
  if (kind === 'angle') {
    const [a, v, b] = geo.points;
    const da = normalize(sub(a, v));
    const db = normalize(sub(b, v));
    if (length(da) < EPSILON || length(db) < EPSILON) return 0;
    // 부동소수 오차로 |cos| 가 1을 약간 넘으면 acos 가 NaN 이 되므로 clamp 한다.
    return Math.acos(Math.min(1, Math.max(-1, dot(da, db))));
  }
  const {a, b} = measureSpan(kind, geo);
  return length(sub(b, a));
}

// ---------------------------------------------------------------------------
// 렌더링 레이아웃
// ---------------------------------------------------------------------------

/** 치수 렌더링 크기(월드 단위). 클라우드 반경 비례 값 × 사용자 설정 배율. */
export interface DimensionStyle {
  /** 측정점과 연장선 시작 사이의 빈 간격. */
  gap: number;
  /** 연장선이 치수선 너머로 튀어나오는 길이. */
  overshoot: number;
  /** 화살촉 길이. */
  arrowSize: number;
  /**
   * `arrowSize` 에 이미 곱해진 사용자 배율. {@link fitStyle} 이 치수선 길이 비례
   * 상한에도 같은 배율을 적용해, 상한에 걸린 짧은 치수선에서도 설정이 보이게 한다.
   */
  arrowScale: number;
  /** 텍스트 높이. */
  textSize: number;
}

export const DEFAULT_STYLE: DimensionStyle = {
  gap: 0.02,
  overshoot: 0.03,
  arrowSize: 0.06,
  arrowScale: 1,
  textSize: 0.1,
};

/**
 * 화살촉 하나가 차지해도 되는 치수선 길이의 최대 비율.
 *
 * 두 개가 마주 보므로 0.5 를 넘으면 서로를 관통한다. 가운데에 약간의 선이 남도록
 * 그보다 작게 잡았다.
 */
const ARROW_SPAN_RATIO = 0.35;

/**
 * 치수선 길이 비례 상한의 배율 1x 기준값.
 *
 * 사용자 배율 슬라이더의 최대치(4x)가 정확히 {@link ARROW_SPAN_RATIO} 에 닿도록
 * 1/4 로 잡아, 짧은 치수선에서도 슬라이더 전 구간이 시각적 차이를 만든다.
 */
const ARROW_SPAN_BASE_RATIO = ARROW_SPAN_RATIO / 4;

/** 치수선(각도면 호)의 길이. 스타일을 치수 크기에 맞출 때 기준이 된다. */
export function spanLengthFor(kind: DimensionKind, geo: DimensionGeometry): number {
  if (kind === 'angle') {
    return Math.abs(geo.offset) * dimensionValue('angle', geo);
  }
  const {a, b} = measureSpan(kind, geo);
  return length(sub(b, a));
}

/**
 * 치수 자신의 길이에 맞춰 화살촉을 줄인 스타일.
 *
 * 기본 크기는 포인트 클라우드 반경에 비례하는데, 넓은 클라우드 안의 작은 물체를
 * 재면 화살촉이 치수선보다 길어져 양 끝 화살촉이 서로를 관통한다(나비넥타이 모양).
 * 치수선 길이에 상한을 걸어 항상 선 안에 들어오게 한다.
 *
 * 상한 자체도 사용자 배율(`arrowScale`)을 따른다 — 반경 비례 값이 고정 상한을
 * 넘는 짧은 치수선에서 상한이 배율을 무시하면 설정 슬라이더가 효과를 잃는다. 배율 상한은
 * {@link ARROW_SPAN_RATIO} 를 넘지 않으므로 관통 방지는 그대로 유지된다.
 *
 * 이미 줄어든 스타일에 다시 적용해도 결과가 같다(멱등) — 레이아웃과 텍스트 위치
 * 계산이 각자 호출해도 어긋나지 않는다.
 */
export function fitStyle(
  kind: DimensionKind,
  geo: DimensionGeometry,
  style: DimensionStyle = DEFAULT_STYLE
): DimensionStyle {
  const spanRatio = Math.min(
    ARROW_SPAN_RATIO,
    ARROW_SPAN_BASE_RATIO * style.arrowScale
  );
  const arrowSize = Math.min(style.arrowSize, spanLengthFor(kind, geo) * spanRatio);
  return arrowSize === style.arrowSize ? style : {...style, arrowSize};
}

export interface DimensionLayout {
  /** 원래 측정점 (연장선의 출발점). */
  anchors: DimensionPoint[];
  /** 연장선 구간. 각 원소가 [시작, 끝]. */
  extensionLines: Array<[DimensionPoint, DimensionPoint]>;
  /** 치수선 시작·끝. `angle` 이면 호의 시작·끝 점. */
  dimStart: DimensionPoint;
  dimEnd: DimensionPoint;
  /** 치수선 방향(단위). 화살촉 회전과 텍스트 정렬에 쓴다. */
  dimDirection: DimensionPoint;
  /** 치수선을 밀어낸 방향(단위). */
  offsetDirection: DimensionPoint;
  /** 텍스트 기준 위치. */
  textPosition: DimensionPoint;
  /** 화살촉이 향하는 방향 — [시작쪽, 끝쪽]. */
  arrowDirections: [DimensionPoint, DimensionPoint];
  /** 실제로 그릴 화살촉 길이. 짧은 치수선에서는 {@link fitStyle} 이 줄인 값이다. */
  arrowSize: number;
  /** `angle` 일 때 호를 이루는 점들. 그 외에는 빈 배열. */
  arcPoints: DimensionPoint[];
}

/** 각도 치수의 호를 이루는 점들. `segments` 는 분할 수(≥1). */
export function angleArcPoints(
  geo: DimensionGeometry,
  segments = 32
): DimensionPoint[] {
  const [a, v, b] = geo.points;
  const da = normalize(sub(a, v));
  const db = normalize(sub(b, v));
  const r = Math.abs(geo.offset);
  if (length(da) < EPSILON || length(db) < EPSILON || r < EPSILON) return [];

  const cosT = Math.min(1, Math.max(-1, dot(da, db)));
  const theta = Math.acos(cosT);
  const n = Math.max(1, Math.floor(segments));

  // 두 변이 정확히 반대 방향이면 회전 평면이 정해지지 않는다. 이때는 치수의
  // 배치 평면을 써서 결정론적으로 호를 그린다.
  let axis = cross(da, db);
  if (length(axis) < EPSILON) {
    axis = planeNormal(geo.plane);
  }
  axis = normalize(axis);

  const out: DimensionPoint[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (theta * i) / n;
    // 로드리게스 회전으로 da 를 axis 둘레로 t 만큼 돌린다.
    const cosA = Math.cos(t);
    const sinA = Math.sin(t);
    const rotated = add(
      add(scale(da, cosA), scale(cross(axis, da), sinA)),
      scale(axis, dot(axis, da) * (1 - cosA))
    );
    out.push(add(v, scale(rotated, r)));
  }
  return out;
}

/**
 * 치수 하나를 그리는 데 필요한 좌표 일괄 산출.
 *
 * 렌더러는 이 결과만 보고 선·화살촉·텍스트를 배치한다.
 */
export function dimensionLayout(
  kind: DimensionKind,
  geo: DimensionGeometry,
  rawStyle: DimensionStyle = DEFAULT_STYLE
): DimensionLayout {
  // 화살촉이 치수선보다 길어지지 않도록 치수 길이에 맞춘 스타일로만 계산한다.
  // 치수가 자체 gap(측정 대상에서 선을 띄우는 간격)을 지정했으면 스타일
  // 기본값 대신 그 값을 쓴다 — 0 이면 선이 측정점(각도는 꼭짓점)에 닿는다.
  const fitted = fitStyle(kind, geo, rawStyle);
  const style =
    typeof geo.gap === 'number' && Number.isFinite(geo.gap) && geo.gap >= 0
      ? {...fitted, gap: geo.gap}
      : fitted;
  if (kind === 'angle') {
    return angleLayout(geo, style);
  }

  const {a, b} = measureSpan(kind, geo);
  const perp = offsetDirection(kind, geo);
  const shift = scale(perp, geo.offset);
  const dimStart = add(a, shift);
  const dimEnd = add(b, shift);
  const dimDirection = normalize(sub(dimEnd, dimStart));

  // 연장선은 원래 측정점에서 대응하는 치수선 끝점으로 긋는다. axis 치수는 두
  // 번째 측정점이 축 밖에 있을 수 있는데, 그때도 원래 점에서 그어야 CAD 도면과
  // 같은 모양이 된다.
  const p0 = geo.points[0];
  const p1 = geo.points[1];
  const extensionLines: Array<[DimensionPoint, DimensionPoint]> = [
    extensionSegment(p0, dimStart, style),
    extensionSegment(p1, dimEnd, style),
  ];

  return {
    anchors: [
      [p0[0], p0[1], p0[2]],
      [p1[0], p1[1], p1[2]],
    ],
    extensionLines,
    dimStart,
    dimEnd,
    dimDirection,
    offsetDirection: perp,
    textPosition: textPositionFor(kind, geo, {dimStart, dimEnd, perp}, style),
    // 화살촉은 치수선 바깥을 향한다 (양 끝에서 서로 반대 방향).
    arrowDirections: [scale(dimDirection, -1), dimDirection],
    arrowSize: style.arrowSize,
    arcPoints: [],
  };
}

/** 각도 치수 레이아웃. `offset` 이 호의 반지름 역할을 한다. */
function angleLayout(geo: DimensionGeometry, style: DimensionStyle): DimensionLayout {
  const [a, v, b] = geo.points;
  const arc = angleArcPoints(geo);
  const r = Math.abs(geo.offset);
  const da = normalize(sub(a, v));
  const db = normalize(sub(b, v));

  // 호를 그릴 수 없는 퇴화 입력(변 길이 0, 반지름 0)에서는 꼭짓점으로 접어둔다.
  const vertex: DimensionPoint = [v[0], v[1], v[2]];
  const dimStart: DimensionPoint = arc.length > 0 ? arc[0] : vertex;
  const dimEnd: DimensionPoint = arc.length > 0 ? arc[arc.length - 1] : vertex;

  // 변이 호보다 짧으면 호까지 닿도록 연장한다. 길면 원래 점까지만 그린다.
  // 두 변은 꼭짓점에서 gap 만큼 떨어져 시작한다(CAD 관례). gap 이 0 이면
  // 꼭짓점에서 만나며, 시작점이 끝점을 넘지 않도록 변 길이로 자른다.
  const reach = r + style.overshoot;
  const endA = Math.max(reach, length(sub(a, v)));
  const endB = Math.max(reach, length(sub(b, v)));
  const extensionLines: Array<[DimensionPoint, DimensionPoint]> = [
    [add(v, scale(da, Math.min(style.gap, endA))), add(v, scale(da, endA))],
    [add(v, scale(db, Math.min(style.gap, endB))), add(v, scale(db, endB))],
  ];

  // 텍스트는 호 중간에서 바깥쪽으로 조금 띄운다.
  const mid: DimensionPoint = arc.length > 0 ? arc[Math.floor(arc.length / 2)] : vertex;
  const outward = normalize(sub(mid, v));
  const [along, perpOff] = geo.textOffset ?? DEFAULT_TEXT_OFFSET;
  // along 은 호 위 위치(0~1), perp 는 반지름 방향 추가 오프셋.
  const alongIdx =
    arc.length > 0
      ? Math.min(arc.length - 1, Math.max(0, Math.round(along * (arc.length - 1))))
      : 0;
  const base = arc.length > 0 ? arc[alongIdx] : mid;
  // 호 위에 그대로 얹으면 호·화살촉이 글자를 관통하므로 바깥으로 한 단 띄운다.
  const textPosition = add(base, scale(outward, perpOff + textLift(style)));

  // 호 양 끝의 접선 방향 (화살촉은 호를 따라 바깥을 향한다).
  const tangentStart =
    arc.length > 1 ? normalize(sub(arc[0], arc[1])) : ([0, 0, 0] as DimensionPoint);
  const tangentEnd =
    arc.length > 1
      ? normalize(sub(arc[arc.length - 1], arc[arc.length - 2]))
      : ([0, 0, 0] as DimensionPoint);

  return {
    anchors: [
      [a[0], a[1], a[2]],
      [v[0], v[1], v[2]],
      [b[0], b[1], b[2]],
    ],
    extensionLines,
    dimStart,
    dimEnd,
    dimDirection: normalize(sub(dimEnd, dimStart)),
    offsetDirection: outward,
    textPosition,
    arrowDirections: [tangentStart, tangentEnd],
    arrowSize: style.arrowSize,
    arcPoints: arc,
  };
}

/** 측정점에서 치수선 끝점까지의 연장선 구간 (gap 만큼 띄우고 overshoot 만큼 넘긴다). */
function extensionSegment(
  anchor: Vec3,
  dimPoint: Vec3,
  style: DimensionStyle
): [DimensionPoint, DimensionPoint] {
  const toDim = sub(dimPoint, anchor);
  const len = length(toDim);
  if (len < EPSILON) {
    return [
      [anchor[0], anchor[1], anchor[2]],
      [dimPoint[0], dimPoint[1], dimPoint[2]],
    ];
  }
  const dir = scale(toDim, 1 / len);
  // 오프셋이 gap 보다도 작으면 연장선을 그릴 자리가 없다. 이때는 측정점에서
  // 치수선까지 그대로 잇는다 (0 길이 선분을 만들지 않기 위함).
  const startDist = Math.min(style.gap, len);
  return [
    add(anchor, scale(dir, startDist)),
    add(anchor, scale(dir, len + style.overshoot)),
  ];
}

// ---------------------------------------------------------------------------
// 텍스트 위치
// ---------------------------------------------------------------------------

interface TextBasis {
  dimStart: DimensionPoint;
  dimEnd: DimensionPoint;
  perp: DimensionPoint;
}

/**
 * 텍스트를 치수선에서 띄우는 기본 높이(월드 단위).
 *
 * perp 오프셋을 그대로 쓰면(=0) 텍스트 중심이 치수선 한가운데에 놓여 선이 글자를
 * 관통하고, 치수선이 짧으면 양 끝 화살촉까지 글자 위에 겹쳐 읽을 수 없다.
 * ISO 129 처럼 치수선 **바로 위**에 얹어 항상 분리되게 한다.
 *
 * 높이는 `텍스트 절반 + 여유`. 여유는 화살촉 반지름(`arrowSize * 0.32`)과 연장선
 * 돌출분보다 커야 그 둘과도 닿지 않으므로 셋 중 최댓값을 쓴다.
 */
export function textLift(style: DimensionStyle): number {
  return (
    style.textSize / 2 + Math.max(style.gap, style.overshoot, style.arrowSize * 0.4)
  );
}

/**
 * 띄우는 방향의 부호. 치수선이 밀려난 쪽(=연장선이 돌출한 쪽)으로 띄워야
 * 측정 대상 위에 텍스트가 얹히지 않는다. `offset` 이 0 이면 양의 방향.
 */
function liftSign(offset: number): number {
  return offset < 0 ? -1 : 1;
}

/**
 * `textOffset`([along, perp]) 을 월드 좌표로 옮긴다.
 * along 은 치수선 방향 0~1 비율, perp 는 {@link textLift} 만큼 띄운 기준선에서
 * 수직 방향으로 더 이동시키는 월드 거리다.
 */
export function textPositionFor(
  kind: DimensionKind,
  geo: DimensionGeometry,
  basis?: TextBasis,
  rawStyle: DimensionStyle = DEFAULT_STYLE
): DimensionPoint {
  // fitStyle 은 멱등이라 이미 맞춰진 스타일이 들어와도 결과가 같다.
  const style = fitStyle(kind, geo, rawStyle);
  if (kind === 'angle') {
    return angleLayout(geo, style).textPosition;
  }
  const b = basis ?? textBasisFor(kind, geo);
  const [along, perpOff] = geo.textOffset ?? DEFAULT_TEXT_OFFSET;
  const span = sub(b.dimEnd, b.dimStart);
  const lift = liftSign(geo.offset) * textLift(style);
  return add(add(b.dimStart, scale(span, along)), scale(b.perp, perpOff + lift));
}

/** `textPositionFor` 의 역변환 — 텍스트를 끌었을 때 새 `textOffset` 을 구한다. */
export function textOffsetFromWorld(
  kind: DimensionKind,
  geo: DimensionGeometry,
  worldPos: Vec3,
  basis?: TextBasis,
  rawStyle: DimensionStyle = DEFAULT_STYLE
): DimensionTextOffset {
  const style = fitStyle(kind, geo, rawStyle);
  const b = basis ?? textBasisFor(kind, geo);
  const span = sub(b.dimEnd, b.dimStart);
  const spanLen = length(span);
  const rel = sub(worldPos, b.dimStart);
  const perp = dot(rel, b.perp) - liftSign(geo.offset) * textLift(style);
  if (spanLen < EPSILON) return [DEFAULT_TEXT_OFFSET[0], perp];
  const dir = scale(span, 1 / spanLen);
  return [dot(rel, dir) / spanLen, perp];
}

function textBasisFor(kind: DimensionKind, geo: DimensionGeometry): TextBasis {
  const {a, b} = measureSpan(kind, geo);
  const perp = offsetDirection(kind, geo);
  const shift = scale(perp, geo.offset);
  return {dimStart: add(a, shift), dimEnd: add(b, shift), perp};
}

// ---------------------------------------------------------------------------
// 폴리라인 · 폴리곤 파생 수치 (속성 패널용)
// ---------------------------------------------------------------------------

/** 열린 폴리라인의 전체 길이. */
export function polylineLength(points: readonly Vec3[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += length(sub(points[i], points[i - 1]));
  }
  return total;
}

/** 닫힌 폴리곤의 둘레 (마지막 → 첫 점 변을 포함). */
export function polygonPerimeter(exterior: readonly Vec3[]): number {
  if (exterior.length < 2) return 0;
  const open = polylineLength(exterior);
  return open + length(sub(exterior[0], exterior[exterior.length - 1]));
}

/**
 * 3D 공간에 놓인 평면 폴리곤의 넓이 (Newell 법선 방식).
 *
 * 점들이 한 평면 위에 있다고 가정한다 — 라벨링으로 찍은 폴리곤은 미세하게
 * 어긋날 수 있는데, Newell 방식은 그 경우에도 최적 평면 기준의 넓이를 준다.
 */
export function polygonArea3D(exterior: readonly Vec3[]): number {
  if (exterior.length < 3) return 0;
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < exterior.length; i++) {
    const c = exterior[i];
    const n = exterior[(i + 1) % exterior.length];
    nx += (c[1] - n[1]) * (c[2] + n[2]);
    ny += (c[2] - n[2]) * (c[0] + n[0]);
    nz += (c[0] - n[0]) * (c[1] + n[1]);
  }
  return Math.hypot(nx, ny, nz) / 2;
}

// ---------------------------------------------------------------------------
// 표기
// ---------------------------------------------------------------------------

/** 미터 기준 환산 배율을 아는 길이 단위 — 표시 설정의 선택 목록 순서 그대로. */
export const KNOWN_DIMENSION_UNITS = [
  'km',
  'm',
  'cm',
  'mm',
  'µm',
  'nm',
  'in',
  'ft',
  'yd',
  'mi',
] as const;

const UNIT_SCALE: Record<string, number> = {
  km: 0.001,
  m: 1,
  cm: 100,
  mm: 1000,
  µm: 1e6,
  um: 1e6, // 'µ' 를 입력하기 어려운 키보드용 별칭
  nm: 1e9,
  in: 1 / 0.0254,
  ft: 1 / 0.3048,
  yd: 1 / 0.9144,
  mi: 1 / 1609.344,
};

/**
 * 길이를 표시 문자열로. 저장값은 항상 월드 단위(미터 가정)이고 여기서만 변환한다.
 * 환산표에 없는 단위(자유 입력)는 월드 값을 그대로 두고 접미사만 붙이며, 빈
 * 단위는 숫자만 남긴다.
 */
export function formatLength(
  value: number,
  unit: DimensionUnit = 'm',
  precision = 3
): string {
  const scaled = value * (UNIT_SCALE[unit] ?? 1);
  const p = Math.min(10, Math.max(0, Math.round(precision)));
  const text = scaled.toFixed(p);
  return unit ? `${text} ${unit}` : text;
}

/**
 * 좌표 한 점을 상태표시줄 한 줄로. 축마다 `formatLength` 와 같은 환산·자릿수를
 * 쓰되 단위 접미사는 맨 끝에 한 번만 붙는다 — 축마다 반복하면 줄이 길어진다.
 *
 * 반올림해서 0 이 된 축은 부호를 버린다: 커서가 평면을 스칠 때 `-0.000` 과
 * `0.000` 이 번갈아 나오면 읽는 사람에게는 값이 흔들리는 것으로만 보인다.
 */
export function formatPoint(
  point: readonly [number, number, number],
  unit: DimensionUnit = 'm',
  precision = 3
): string {
  const p = Math.min(10, Math.max(0, Math.round(precision)));
  const scale = UNIT_SCALE[unit] ?? 1;
  const [x, y, z] = point.map(v => {
    const text = (v * scale).toFixed(p);
    return Number(text) === 0 ? (0).toFixed(p) : text;
  });
  return `x: ${x} y: ${y} z: ${z}${unit ? ` ${unit}` : ''}`;
}

/** 라디안 각도를 도(°) 표시 문자열로. */
export function formatAngle(radians: number, precision = 1): string {
  const deg = (radians * 180) / Math.PI;
  const p = Math.min(10, Math.max(0, Math.round(precision)));
  return `${deg.toFixed(p)}°`;
}

/** 치수 하나가 화면에 보여줄 문자열 (사용자 라벨이 있으면 그것을 우선). */
export function formatDimension(
  kind: DimensionKind,
  geo: DimensionGeometry,
  opts: {label?: string | null; unit?: DimensionUnit; precision?: number} = {}
): string {
  if (opts.label) return opts.label;
  const value = dimensionValue(kind, geo);
  return kind === 'angle'
    ? formatAngle(value, opts.precision ?? 1)
    : formatLength(value, opts.unit ?? 'm', opts.precision ?? 3);
}
