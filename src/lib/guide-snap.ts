/**
 * 가이드 라인을 치수(및 가이드) 끝점의 스냅 대상으로 만든다.
 *
 * 두 종류의 후보를 낸다.
 *  1. **이산 후보** — segment 끝점, 가이드쌍의 근접 교차점. 커서와 무관하게 미리
 *     계산할 수 있어 기존 object-snap 파이프라인(`pickBestSnap`)에 그대로 얹는다.
 *  2. **연속 스냅** — 커서에 가장 가까운 "가이드 선 위 임의 점". 카메라·커서를 알아야
 *     하므로 매 픽마다 계산한다.
 *
 * 스냅은 입력 보조일 뿐이다 — 확정된 치수/가이드는 자유 좌표를 갖는다.
 */

import {EPSILON, length, type Vec3} from '@/lib/dimension-geometry';
import type {ProjectFn, SnapCandidate} from '@/lib/dimension-snap';
import {
  guideDirection,
  guideEndpoints,
  guideLayout,
  guideOrigin,
  lineLineClosestPoints,
  type Bounds,
} from '@/lib/guide-geometry';
import type {GuideGeometry, GuideKind, GuidePoint} from '@/types/guide';

/** 스냅 계산에 필요한 가이드의 최소 모양 (서버·편집·렌더 행 모두 만족). */
export interface SnapGuide {
  id: string;
  kind: GuideKind;
  geometry: GuideGeometry;
  isHidden?: boolean;
}

// ---------------------------------------------------------------------------
// 이산 후보 (끝점 · 교차점)
// ---------------------------------------------------------------------------

/** 점이 가이드의 실제 범위 안에 있는지. 무한선은 항상 true, 유한 segment 만 [0,1] 검사. */
function withinGuideExtent(guide: SnapGuide, point: Vec3): boolean {
  if (guide.kind !== 'segment' || guide.geometry.infinite) return true;
  const [p0, p1] = guide.geometry.points;
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const dz = p1[2] - p0[2];
  const len2 = dx * dx + dy * dy + dz * dz;
  if (len2 < EPSILON) return true;
  const t =
    ((point[0] - p0[0]) * dx + (point[1] - p0[1]) * dy + (point[2] - p0[2]) * dz) /
    len2;
  return t >= -1e-6 && t <= 1 + 1e-6;
}

/**
 * segment 끝점 + 가이드쌍의 근접 교차점을 스냅 후보로 낸다.
 *
 * @param intersectionTol 두 가이드 선이 "교차한다"고 볼 최대 월드 거리
 *   (스큐/평행 쌍의 무의미한 중점을 후보에서 뺀다). 보통 클라우드 반경 비례값.
 */
export function guideDiscreteSnaps(
  guides: readonly SnapGuide[],
  intersectionTol: number
): SnapCandidate[] {
  const out: SnapCandidate[] = [];
  const visible = guides.filter(g => !g.isHidden);

  // segment 끝점.
  for (const g of visible) {
    const ends = guideEndpoints(g);
    if (ends) for (const p of ends) out.push({position: p, source: 'guide'});
  }

  // 가이드쌍의 근접 교차점.
  for (let i = 0; i < visible.length; i++) {
    for (let j = i + 1; j < visible.length; j++) {
      const gi = visible[i];
      const gj = visible[j];
      const oi = guideOrigin(gi.geometry);
      const di = guideDirection(gi.kind, gi.geometry);
      const oj = guideOrigin(gj.geometry);
      const dj = guideDirection(gj.kind, gj.geometry);
      if (length(di) < EPSILON || length(dj) < EPSILON) continue;

      const r = lineLineClosestPoints(oi, di, oj, dj);
      if (r.parallel || r.distance > intersectionTol) continue;
      // 유한 segment 라면 교차가 실제 범위 안에 있어야 한다.
      if (!withinGuideExtent(gi, r.p1) || !withinGuideExtent(gj, r.p2)) continue;

      const mid: GuidePoint = [
        (r.p1[0] + r.p2[0]) / 2,
        (r.p1[1] + r.p2[1]) / 2,
        (r.p1[2] + r.p2[2]) / 2,
      ];
      out.push({position: mid, source: 'guide'});
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 연속 스냅 (가이드 선 위 임의 점)
// ---------------------------------------------------------------------------

/** 화면 선분 A→B 위에서 커서에 가장 가까운 지점의 매개변수 t (0~1). */
function closestParamOnScreenSegment(
  a: {x: number; y: number},
  b: {x: number; y: number},
  p: {x: number; y: number}
): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby;
  if (len2 < 1e-9) return 0;
  const t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2;
  return Math.min(1, Math.max(0, t));
}

/** 연속 스냅 결과: 월드 위치와 커서까지의 화면 거리. */
export interface GuideLineSnap {
  candidate: SnapCandidate;
  dist: number;
}

type ProjectedPoint = NonNullable<ReturnType<ProjectFn>>;

/** 카메라 앞쪽으로 잘라낸 월드 선분과 그 투영. */
interface FrontSegment {
  a: GuidePoint;
  b: GuidePoint;
  A: ProjectedPoint;
  B: ProjectedPoint;
}

/**
 * 월드 선분을 카메라 앞쪽 부분만 남기고 잘라 투영한다.
 *
 * 원근 투영에서 카메라 뒤 점은 원근 나눗셈에 뒤집혀 엉뚱한 화면 좌표가 나온다.
 * 예전에는 한쪽 끝점만 뒤로 가도 가이드 전체를 스냅에서 제외했는데, 클라우드
 * AABB 전체 길이로 클리핑되는 축·무한 가이드는 카메라를 클라우드 안쪽으로
 * 줌인하는 것만으로 끝점이 카메라 뒤로 넘어가 — 화면에 멀쩡히 보이는 선인데 —
 * 선위 스냅이 통째로 동작하지 않았다. 클립 w(원근 분모)는 월드 매개변수에 선형이므로
 * w 를 보간해 니어 평면 직전에서 선분을 자르고 앞쪽 부분만 쓴다.
 *
 * 직교 투영(카메라 뒤 점도 w > 0)은 화면 좌표가 뒤집히지 않으므로 그대로
 * 통과시키고, w 를 주지 않는 projector 는 자를 방법이 없어 종전대로 건너뛴다.
 */
function clipSegmentToCameraFront(
  points: readonly [GuidePoint, GuidePoint],
  project: ProjectFn
): FrontSegment | null {
  const [a, b] = points;
  const A = project(a);
  const B = project(b);
  if (!A || !B) return null;
  if (A.inFront && B.inFront) return {a, b, A, B};
  if (!A.inFront && !B.inFront) return null;

  const frontFirst = A.inFront;
  const front = frontFirst ? {p: a, s: A} : {p: b, s: B};
  const back = frontFirst ? {p: b, s: B} : {p: a, s: A};
  if (back.s.w !== undefined && back.s.w > 0) {
    // 직교 투영: 카메라 평면 뒤 점도 화면 좌표가 유효하다.
    return {a, b, A, B};
  }
  if (front.s.w === undefined || back.s.w === undefined || front.s.w <= 0) {
    return null;
  }

  // w(t) = wFront + t·(wBack − wFront) 가 니어 평면 직전(δ)이 되는 t 에서 자른다.
  const delta = front.s.w * 1e-3;
  const t = (delta - front.s.w) / (back.s.w - front.s.w);
  if (!(t > 0 && t < 1)) return null;
  const cut: GuidePoint = [
    front.p[0] + t * (back.p[0] - front.p[0]),
    front.p[1] + t * (back.p[1] - front.p[1]),
    front.p[2] + t * (back.p[2] - front.p[2]),
  ];
  const C = project(cut);
  if (!C || !C.inFront) return null;
  return frontFirst ? {a, b: cut, A, B: C} : {a: cut, b, A: C, B};
}

/**
 * 커서에 가장 가까운 "가이드 선 위 점".
 *
 * 각 가이드의 렌더 선분을 카메라 앞쪽으로 클리핑해 화면에 투영하고, 그 화면
 * 선분에서 커서에 가장 가까운 지점의 매개변수 t 를 구한 뒤, t 를 월드
 * 매개변수로 되돌려 월드 선분을 보간한다. 두 끝점이 모두 선 위에 있으므로
 * 보간 결과도 반드시 가이드 선 위에 남고, 원근 보정 덕에 그 점은 정확히 커서
 * 아래로 재투영된다.
 */
export function closestPointOnGuidesToCursor(
  guides: readonly SnapGuide[],
  bounds: Bounds,
  cursor: {x: number; y: number},
  project: ProjectFn,
  threshold = 14
): GuideLineSnap | null {
  let best: GuideLineSnap | null = null;
  let bestDist = threshold;

  for (const g of guides) {
    if (g.isHidden) continue;
    const layout = guideLayout(g, bounds);
    if (!layout) continue;
    const front = clipSegmentToCameraFront(layout.points, project);
    if (!front) continue;
    const {a, b, A, B} = front;

    const t = closestParamOnScreenSegment(A, B, cursor);
    const sx = A.x + t * (B.x - A.x);
    const sy = A.y + t * (B.y - A.y);
    const dist = Math.hypot(sx - cursor.x, sy - cursor.y);
    if (dist <= bestDist) {
      // 원근 투영에서는 화면 t 와 월드 매개변수가 선형으로 대응하지 않는다 —
      // 깊이가 다른 끝점 사이는 카메라에 가까운 쪽이 화면에서 길게 늘어난다.
      // 끝점의 클립 w 를 알면 화면 t 를 월드 s 로 정확히 되돌릴 수 있다:
      //   s = t·wA / (wB + t·(wA − wB))
      // w 를 주지 않는 projector(직교 투영·테스트)는 선형 대응이므로 s = t.
      const s =
        A.w !== undefined && B.w !== undefined && A.w > 0 && B.w > 0
          ? (t * A.w) / (B.w + t * (A.w - B.w))
          : t;
      const world: GuidePoint = [
        a[0] + s * (b[0] - a[0]),
        a[1] + s * (b[1] - a[1]),
        a[2] + s * (b[2] - a[2]),
      ];
      best = {candidate: {position: world, source: 'guide'}, dist};
      bestDist = dist;
    }
  }
  return best;
}
