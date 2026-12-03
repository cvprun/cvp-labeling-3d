/**
 * 가이드 라인의 순수 기하 계산.
 *
 * three.js 에 의존하지 않는 숫자 계산만 담아 단위 테스트가 가능하게 한다
 * (`dimension-geometry.ts` 와 같은 규약). 렌더러·스냅 모듈은 여기서 나온 좌표를
 * 쓰기만 한다. 벡터 유틸은 `dimension-geometry.ts` 의 것을 그대로 재사용한다.
 */

import {
  add,
  axisVector,
  dot,
  EPSILON,
  length,
  normalize,
  scale,
  sub,
  type Vec3,
} from '@/lib/dimension-geometry';
import type {
  Guide,
  GuideAxis,
  GuideGeometry,
  GuideKind,
  GuidePoint,
} from '@/types/guide';

/** 축 정렬 AABB. 무한선을 렌더 가능한 선분으로 클리핑할 때 쓴다. */
export interface Bounds {
  min: GuidePoint;
  max: GuidePoint;
}

// ---------------------------------------------------------------------------
// 기본 기하
// ---------------------------------------------------------------------------

/** 가이드 선이 지나는 기준점 (points[0]). */
export function guideOrigin(geo: GuideGeometry): GuidePoint {
  const p = geo.points[0];
  return [p[0], p[1], p[2]];
}

/**
 * 가이드 선의 방향(단위 벡터).
 * axis 는 축 단위벡터, segment 는 두 점을 잇는 방향. 퇴화 시 [0,0,0].
 */
export function guideDirection(kind: GuideKind, geo: GuideGeometry): GuidePoint {
  if (kind === 'axis') {
    return geo.axis ? axisVector(geo.axis as GuideAxis) : [0, 0, 0];
  }
  return normalize(sub(geo.points[1], geo.points[0]));
}

/** segment 가이드의 두 끝점. axis 는 고정 끝점이 없으므로 null. */
export function guideEndpoints(
  guide: Pick<Guide, 'kind' | 'geometry'>
): GuidePoint[] | null {
  if (guide.kind !== 'segment') return null;
  const [p0, p1] = guide.geometry.points;
  return [
    [p0[0], p0[1], p0[2]],
    [p1[0], p1[1], p1[2]],
  ];
}

// ---------------------------------------------------------------------------
// 클리핑 · 최근접점 · 교차
// ---------------------------------------------------------------------------

/**
 * 무한 직선을 축 정렬 박스로 클리핑한다 (슬랩 방식).
 *
 * `dir` 은 정규화돼 있다고 가정한다. 직선이 박스와 만나면 안쪽 구간의 양 끝점을,
 * 아예 스치지 않으면 null 을 돌려준다.
 */
export function clipLineToBox(
  origin: Vec3,
  dir: Vec3,
  bounds: Bounds
): [GuidePoint, GuidePoint] | null {
  let tmin = -Infinity;
  let tmax = Infinity;
  for (let i = 0; i < 3; i++) {
    const o = origin[i];
    const d = dir[i];
    const lo = bounds.min[i];
    const hi = bounds.max[i];
    if (Math.abs(d) < EPSILON) {
      // 이 축에 평행하다 — 슬랩 밖이면 교차 없음.
      if (o < lo || o > hi) return null;
    } else {
      let t1 = (lo - o) / d;
      let t2 = (hi - o) / d;
      if (t1 > t2) [t1, t2] = [t2, t1];
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
  }
  return [add(origin, scale(dir, tmin)), add(origin, scale(dir, tmax))];
}

/** 박스 대각선 길이. 클리핑 실패 시 폴백 선분 길이로 쓴다. */
export function boundsDiagonal(bounds: Bounds): number {
  return length(sub(bounds.max, bounds.min));
}

/**
 * 무한 직선(origin 방향 dir) 위에서 점 p 에 가장 가까운 점.
 * `dir` 이 영벡터면 origin 을 그대로 돌려준다.
 */
export function closestPointOnLine(origin: Vec3, dir: Vec3, p: Vec3): GuidePoint {
  const dd = dot(dir, dir);
  if (dd < EPSILON) return [origin[0], origin[1], origin[2]];
  const t = dot(sub(p, origin), dir) / dd;
  return add(origin, scale(dir, t));
}

/** 선분 a→b 위에서 점 p 에 가장 가까운 점 (양 끝으로 clamp). */
export function closestPointOnSegment(a: Vec3, b: Vec3, p: Vec3): GuidePoint {
  const ab = sub(b, a);
  const len2 = dot(ab, ab);
  if (len2 < EPSILON) return [a[0], a[1], a[2]];
  const t = Math.min(1, Math.max(0, dot(sub(p, a), ab) / len2));
  return add(a, scale(ab, t));
}

/**
 * 가이드 선 위에서 점 p 에 가장 가까운 점.
 * axis · 무한 segment 는 무한 직선으로, 유한 segment 는 선분으로 clamp 한다.
 */
export function closestPointOnGuide(
  guide: Pick<Guide, 'kind' | 'geometry'>,
  p: Vec3
): GuidePoint {
  if (guide.kind === 'axis') {
    return closestPointOnLine(
      guideOrigin(guide.geometry),
      guideDirection('axis', guide.geometry),
      p
    );
  }
  const [p0, p1] = guide.geometry.points;
  if (guide.geometry.infinite) {
    return closestPointOnLine(p0, sub(p1, p0), p);
  }
  return closestPointOnSegment(p0, p1, p);
}

/** 두 무한 직선의 최근접점 쌍과 그 사이 거리. 거의 평행하면 parallel=true. */
export interface LineLineClosest {
  p1: GuidePoint;
  p2: GuidePoint;
  distance: number;
  parallel: boolean;
}

/**
 * 두 무한 직선의 최근접점.
 *
 * 교차(또는 근접)하면 두 점이 거의 같고 distance 가 작다. 이 중점을 가이드
 * 교차 스냅 후보로 쓴다. 거의 평행하면 최근접점이 유일하지 않으므로 parallel 을
 * 세워 호출부가 후보에서 빼게 한다.
 */
export function lineLineClosestPoints(
  o1: Vec3,
  d1: Vec3,
  o2: Vec3,
  d2: Vec3
): LineLineClosest {
  const a = dot(d1, d1);
  const b = dot(d1, d2);
  const c = dot(d2, d2);
  const w0 = sub(o1, o2);
  const d = dot(d1, w0);
  const e = dot(d2, w0);
  const denom = a * c - b * b;

  // denom 이 0에 가까우면 두 방향이 거의 평행하다.
  if (Math.abs(denom) < EPSILON || a < EPSILON || c < EPSILON) {
    const p1: GuidePoint = [o1[0], o1[1], o1[2]];
    const p2 = closestPointOnLine(o2, d2, o1);
    return {p1, p2, distance: length(sub(p1, p2)), parallel: true};
  }

  const s = (b * e - c * d) / denom;
  const t = (a * e - b * d) / denom;
  const p1 = add(o1, scale(d1, s));
  const p2 = add(o2, scale(d2, t));
  return {p1, p2, distance: length(sub(p1, p2)), parallel: false};
}

// ---------------------------------------------------------------------------
// 렌더 레이아웃
// ---------------------------------------------------------------------------

export interface GuideLayout {
  /** 렌더할 선분의 두 끝점. */
  points: [GuidePoint, GuidePoint];
  /** 선 방향(단위). 히트 테스트·정렬에 쓴다. */
  direction: GuidePoint;
}

/**
 * 가이드 하나를 그리는 데 필요한 선분 좌표.
 *
 * axis · 무한 segment 는 무한선을 박스로 클리핑한다. 클리핑이 실패하면(원점이
 * 박스 밖 등) 원점 기준 대각선 길이의 선분으로 폴백한다. 유한 segment 는 두 점을
 * 그대로 쓴다. 방향이 퇴화(두 점 일치)면 null.
 */
export function guideLayout(
  guide: Pick<Guide, 'kind' | 'geometry'>,
  bounds: Bounds
): GuideLayout | null {
  const dir = guideDirection(guide.kind, guide.geometry);
  if (length(dir) < EPSILON) return null;

  if (guide.kind === 'segment' && !guide.geometry.infinite) {
    const [p0, p1] = guide.geometry.points;
    return {
      points: [
        [p0[0], p0[1], p0[2]],
        [p1[0], p1[1], p1[2]],
      ],
      direction: dir,
    };
  }

  const origin = guideOrigin(guide.geometry);
  const clipped = clipLineToBox(origin, dir, bounds);
  if (clipped) return {points: clipped, direction: dir};

  // 폴백: 원점 좌우로 대각선 절반씩 뻗은 선분.
  const half = Math.max(boundsDiagonal(bounds), 1) / 2;
  return {
    points: [add(origin, scale(dir, -half)), add(origin, scale(dir, half))],
    direction: dir,
  };
}

// ---------------------------------------------------------------------------
// 검증 (RPC 규칙과 동일한 클라이언트측 가드)
// ---------------------------------------------------------------------------

function isFinitePoint(p: unknown): p is GuidePoint {
  return (
    Array.isArray(p) &&
    p.length === 3 &&
    p.every(n => typeof n === 'number' && Number.isFinite(n))
  );
}

/**
 * 가이드 지오메트리가 저장 가능한 형태인지 검사한다.
 * replace_sample_guides RPC 의 검증 규칙과 일치하며, 저장 전 클라이언트 가드로 쓴다.
 * 문제가 없으면 null, 있으면 사람이 읽을 수 있는 사유 문자열을 돌려준다.
 */
export function guideGeometryError(kind: GuideKind, geo: GuideGeometry): string | null {
  if (!geo || !Array.isArray(geo.points)) return 'points must be an array';
  const expected = kind === 'axis' ? 1 : 2;
  if (geo.points.length !== expected) {
    return `kind ${kind} needs ${expected} point(s)`;
  }
  if (!geo.points.every(isFinitePoint)) return 'each point must be [x, y, z] numbers';

  if (kind === 'axis') {
    if (geo.axis !== 'x' && geo.axis !== 'y' && geo.axis !== 'z') {
      return 'axis must be one of x/y/z when kind is axis';
    }
  } else if (geo.axis != null) {
    return 'axis is only allowed when kind is axis';
  }

  if (geo.infinite != null) {
    if (typeof geo.infinite !== 'boolean') return 'infinite must be a boolean';
    if (kind === 'axis') return 'infinite is only allowed when kind is segment';
  }
  return null;
}

/** 저장 가능 여부 불리언 단축. */
export function isGuideGeometryValid(kind: GuideKind, geo: GuideGeometry): boolean {
  return guideGeometryError(kind, geo) === null;
}
