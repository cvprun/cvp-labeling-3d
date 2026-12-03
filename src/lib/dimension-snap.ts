/**
 * 치수 끝점을 정확한 위치에 찍기 위한 스냅 후보 산출 (AutoCAD 의 object snap).
 *
 * **스냅은 입력 보조일 뿐이다.** 확정된 치수는 자유 좌표를 가지며 스냅 대상을
 * 추적하지 않는다 — `replace_annotations` 가 저장할 때마다 모든 어노테이션 UUID 를
 * 재발급하므로, 치수가 큐보이드 id 를 참조해 따라다니게 만들 수 없기 때문이다.
 * 박스를 따라가는 치수가 필요하면 큐보이드 자동 치수(파생 렌더)를 쓴다.
 */

import {
  add,
  cross,
  dot,
  length,
  normalize,
  rotateEuler,
  scale,
  sub,
  type Vec3,
} from '@/lib/dimension-geometry';
import type {
  CuboidGeometry,
  Keypoints3DGeometry,
  Point3DGeometry,
  Polygon3DGeometry,
  Polyline3DGeometry,
} from '@/types/dataset';
import type {DimensionPoint} from '@/types/dimension';

/** 스냅 후보의 출처. UI 아이콘과 ON/OFF 토글의 단위가 된다. */
export type SnapSource = 'cloud' | 'cuboid' | 'vertex' | 'ground' | 'guide';

/** 큐보이드 스냅 후보의 세부 종류 (마커 모양 구분용). */
export type CuboidSnapKind = 'corner' | 'edge' | 'face' | 'center';

export interface SnapCandidate {
  position: DimensionPoint;
  source: SnapSource;
  kind?: CuboidSnapKind;
}

/** 스냅 종류별 ON/OFF. localStorage 에 영속된다. */
export type SnapSettings = Record<SnapSource, boolean>;

export const DEFAULT_SNAP_SETTINGS: SnapSettings = {
  cloud: true,
  cuboid: true,
  vertex: true,
  ground: false,
  guide: true,
};

// ---------------------------------------------------------------------------
// 큐보이드
// ---------------------------------------------------------------------------

/**
 * 큐보이드의 스냅 후보 27개.
 * 꼭짓점 8 + 모서리 중점 12 + 면 중심 6 + 박스 중심 1.
 *
 * 박스 간 간격(clearance)을 재려면 이 점들이 필요하다 — 클라우드 표면만으로는
 * 박스의 논리적 모서리를 정확히 집을 수 없다.
 */
export function cuboidSnapPoints(geo: CuboidGeometry): SnapCandidate[] {
  const [hx, hy, hz] = [
    geo.dimensions[0] / 2,
    geo.dimensions[1] / 2,
    geo.dimensions[2] / 2,
  ];
  const out: SnapCandidate[] = [];
  const push = (local: Vec3, kind: CuboidSnapKind) => {
    out.push({
      position: add(geo.position, rotateEuler(local, geo.rotation)),
      source: 'cuboid',
      kind,
    });
  };

  // 꼭짓점 8.
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        push([sx * hx, sy * hy, sz * hz], 'corner');
      }
    }
  }

  // 모서리 중점 12 — 한 축은 0, 나머지 두 축이 ±.
  for (const [a, b] of [
    [1, 2],
    [0, 2],
    [0, 1],
  ] as const) {
    for (const sa of [-1, 1]) {
      for (const sb of [-1, 1]) {
        const local: [number, number, number] = [0, 0, 0];
        local[a] = sa * [hx, hy, hz][a];
        local[b] = sb * [hx, hy, hz][b];
        push(local, 'edge');
      }
    }
  }

  // 면 중심 6.
  for (const axis of [0, 1, 2] as const) {
    for (const sign of [-1, 1]) {
      const local: [number, number, number] = [0, 0, 0];
      local[axis] = sign * [hx, hy, hz][axis];
      push(local, 'face');
    }
  }

  // 박스 중심.
  push([0, 0, 0], 'center');
  return out;
}

// ---------------------------------------------------------------------------
// 벡터 어노테이션 정점
// ---------------------------------------------------------------------------

type VectorGeometry =
  Point3DGeometry | Polyline3DGeometry | Polygon3DGeometry | Keypoints3DGeometry;

/** 3D 벡터 어노테이션의 정점을 스냅 후보로 낸다. */
export function vertexSnapPoints(
  geometryType: string,
  geometry: VectorGeometry
): SnapCandidate[] {
  const asCandidate = (p: DimensionPoint): SnapCandidate => ({
    position: p,
    source: 'vertex',
  });

  switch (geometryType) {
    case 'point_3d': {
      const g = geometry as Point3DGeometry;
      return [asCandidate([g.x, g.y, g.z])];
    }
    case 'polyline_3d': {
      const g = geometry as Polyline3DGeometry;
      return g.points.map(p => asCandidate([p[0], p[1], p[2]]));
    }
    case 'polygon_3d': {
      const g = geometry as Polygon3DGeometry;
      return g.exterior.map(p => asCandidate([p[0], p[1], p[2]]));
    }
    case 'keypoints_3d': {
      const g = geometry as Keypoints3DGeometry;
      // 보이지 않는(visibility 0) 노드는 화면에 없으므로 스냅 대상에서 뺀다.
      return g.nodes
        .filter(n => n.visibility !== 0)
        .map(n => asCandidate([n.x, n.y, n.z]));
    }
    default:
      return [];
  }
}

// ---------------------------------------------------------------------------
// 후보 선택
// ---------------------------------------------------------------------------

/** 월드 좌표를 화면 픽셀로 옮기는 함수. 캔버스가 주입한다. */
export type ProjectFn = (p: Vec3) => {
  x: number;
  y: number;
  inFront: boolean;
  /**
   * 클립 공간 w (원근 나눗셈 분모). 화면 매개변수 ↔ 월드 매개변수의 원근 보정
   * (가이드 선 위 연속 스냅)에 쓰인다. 직교 투영이나 테스트 projector 는 생략
   * 가능 — 그 경우 화면·월드 매개변수가 선형 대응이라 보정이 필요 없다.
   */
  w?: number;
} | null;

/**
 * 커서에 가장 가까운 스냅 후보. 화면 거리로 재기 때문에 원근에 관계없이
 * "눈에 가까운" 점이 잡힌다.
 *
 * @param threshold 스냅이 걸리는 최대 화면 거리(픽셀)
 */
export function pickBestSnap(
  candidates: readonly SnapCandidate[],
  cursor: {x: number; y: number},
  project: ProjectFn,
  threshold = 14
): SnapCandidate | null {
  let best: SnapCandidate | null = null;
  let bestDist = threshold;
  for (const candidate of candidates) {
    const screen = project(candidate.position);
    // 카메라 뒤의 점은 투영이 뒤집혀 엉뚱한 자리에 찍히므로 제외한다.
    if (!screen || !screen.inFront) continue;
    const dist = Math.hypot(screen.x - cursor.x, screen.y - cursor.y);
    if (dist <= bestDist) {
      bestDist = dist;
      best = candidate;
    }
  }
  return best;
}

/** 활성화된 출처의 후보만 남긴다. */
export function filterBySettings(
  candidates: readonly SnapCandidate[],
  settings: SnapSettings
): SnapCandidate[] {
  return candidates.filter(c => settings[c.source]);
}

/**
 * 지면 스냅: 추정된 지면 높이로 점을 눌러 내린다.
 * `upAxis` 는 클라우드의 상방 축이며, 그 성분만 지면 높이로 바꾼다.
 */
export function groundSnapPoint(
  point: Vec3,
  groundHeight: number,
  upAxis: 'y' | 'z'
): SnapCandidate {
  const position: DimensionPoint = [point[0], point[1], point[2]];
  position[upAxis === 'y' ? 1 : 2] = groundHeight;
  return {position, source: 'ground'};
}

/**
 * 배치 클릭이 최종적으로 찍을 점을 결정한다 (치수·가이드 공용 우선순위).
 *
 * 객체 스냅이 클라우드 픽보다 우선한다 — 커서에 더 가까운 클라우드 점이 있어도
 * 박스 꼭짓점이 사용자가 의도한 점이다. 스냅된 점은 이미 정확한 좌표이므로
 * 지면으로 누르지 않는다. 지면 스냅은 두 얼굴을 가진다: 클라우드 픽이 있으면
 * 그 점을 지면 높이로 눌러 내리는 수정자이고, 픽이 없으면(포인트 스냅 OFF
 * 이거나 클릭이 클라우드를 벗어난 경우) 커서 광선을 지면 평면에 떨어뜨리는
 * 독립 스냅이다 — 그래야 스냅 대상을 "지면"만 켜도 동작한다. 스냅 마커와 클릭
 * 확정이 같은 함수를 거치므로 미리보기와 실제로 찍히는 점이 항상 일치한다.
 *
 * @param snapped 커서 아래의 객체 스냅 후보 (이미 설정으로 필터링된 결과)
 * @param pickCloud 클라우드 표면 픽 (GPU) — cloud 설정이 켜져 있을 때만 불린다
 * @param ground 지면 = 참조 그리드가 그려지는 평면 (캔버스가 높이를 주입).
 *   null 이면 지면 스냅 비활성.
 * @param pickGroundPlane 커서 광선 ∩ 지면 평면 (캔버스가 주입) — ground 설정이
 *   켜져 있고 클라우드 픽이 없을 때만 불린다.
 */
export function resolvePlacementPoint(
  snapped: SnapCandidate | null,
  pickCloud: () => DimensionPoint | null,
  settings: SnapSettings,
  ground: {height: number; upAxis: 'y' | 'z'} | null,
  pickGroundPlane?: () => DimensionPoint | null
): SnapCandidate | null {
  if (snapped) {
    return snapped;
  }
  const picked = settings.cloud ? pickCloud() : null;
  if (picked) {
    if (settings.ground && ground) {
      return groundSnapPoint(picked, ground.height, ground.upAxis);
    }
    return {position: picked, source: 'cloud'};
  }
  if (settings.ground && ground && pickGroundPlane) {
    const onPlane = pickGroundPlane();
    if (onPlane) {
      return {position: onPlane, source: 'ground'};
    }
  }
  return null;
}

/**
 * 선분 위에서 커서에 가장 가까운 점 (모서리 위 임의 지점 스냅).
 * 현재 UI 에서는 쓰지 않지만, 모서리 중점 외의 위치를 집어야 할 때를 위해 둔다.
 */
export function closestPointOnSegment(a: Vec3, b: Vec3, p: Vec3): DimensionPoint {
  const ab = sub(b, a);
  const len2 = dot(ab, ab);
  if (len2 < 1e-12) return [a[0], a[1], a[2]];
  const t = Math.min(1, Math.max(0, dot(sub(p, a), ab) / len2));
  return add(a, scale(ab, t));
}

/** 세 점이 이루는 평면의 단위 법선. 공선이면 [0,0,0]. */
export function planeNormalFrom(a: Vec3, b: Vec3, c: Vec3): DimensionPoint {
  const n = cross(sub(b, a), sub(c, a));
  return length(n) < 1e-12 ? [0, 0, 0] : normalize(n);
}
