/**
 * 스냅 마커(배치 클릭이 잡을 점 표시)의 색·크기 계산.
 *
 * 색은 기본이 스냅 종류별 자동색이다 — 꼭짓점/모서리/면을 눈으로 구분하는 것이
 * 마커의 정보값이기 때문. 표시 설정에서 단일 색을 강제하거나 크기 배율을 조절할
 * 수 있고, 치수·가이드 도구의 두 마커 경로가 이 모듈을 공유한다.
 */

import type {CuboidSnapKind, SnapSource} from '@/lib/dimension-snap';

export interface SnapMarkerStyle {
  /** 마커 반지름 배율 (1 = 기본). */
  scale: number;
  /** 단일 색 오버라이드(#rrggbb). null 이면 종류별 자동색. */
  color: string | null;
}

export const DEFAULT_SNAP_MARKER_STYLE: SnapMarkerStyle = {scale: 1, color: null};

/** 마커 반지름 배율의 허용 범위. 표시 설정 슬라이더와 동일하다. */
export const SNAP_MARKER_SCALE_MIN = 0.25;
export const SNAP_MARKER_SCALE_MAX = 4;

/** 종류별 자동색. cuboid 는 kind 로 다시 갈라진다 (corner/edge/그 외). */
const AUTO_COLORS: Record<SnapSource, number> = {
  cloud: 0xfacc15,
  cuboid: 0xa78bfa,
  vertex: 0xf472b6,
  ground: 0xfacc15,
  guide: 0x2dd4bf,
};

/** '#rrggbb' 를 숫자 색으로. 형식이 다르면 null (자동색 폴백 신호). */
export function parseHexColor(hex: string): number | null {
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? parseInt(hex.slice(1), 16) : null;
}

/** 이 후보의 마커 색. 유효한 오버라이드가 있으면 그것을, 아니면 종류별 자동색. */
export function snapMarkerColor(
  candidate: {source: SnapSource; kind?: CuboidSnapKind},
  style?: SnapMarkerStyle | null
): number {
  const override = style?.color ? parseHexColor(style.color) : null;
  if (override !== null) {
    return override;
  }
  if (candidate.source === 'cuboid') {
    if (candidate.kind === 'corner') {
      return 0x38bdf8;
    }
    if (candidate.kind === 'edge') {
      return 0x4ade80;
    }
  }
  return AUTO_COLORS[candidate.source];
}

/** 표시 설정의 배율 값을 슬라이더 허용 범위로 자른다 (비정상 값은 1). */
function clampedScale(style?: SnapMarkerStyle | null): number {
  const raw = style?.scale;
  return typeof raw === 'number' && Number.isFinite(raw)
    ? Math.max(SNAP_MARKER_SCALE_MIN, Math.min(SNAP_MARKER_SCALE_MAX, raw))
    : 1;
}

/**
 * 마커 반지름(월드). 클라우드 반경 비례값에 최소 바닥(0.02)을 깔고 배율을
 * 곱한다 — 바닥은 아주 작은 클라우드에서도 마커가 보이게 하는 값이라 배율
 * 앞에 적용한다. 화면 고정 재계산이 돌기 전까지의 폴백 스케일이기도 하다.
 */
export function snapMarkerRadius(
  cloudRadius: number,
  style?: SnapMarkerStyle | null
): number {
  return Math.max(0.02, (cloudRadius || 1) * 0.012) * clampedScale(style);
}

/** 화면 고정 마커의 기본 반지름(px). 배율 1일 때 사용자에게 보이는 크기. */
export const SNAP_MARKER_SCREEN_RADIUS_PX = 12;

/**
 * 마커 반지름(px, 화면 고정). 확대/축소와 무관하게 항상 이 픽셀 크기로 보이며,
 * 표시 설정의 배율 슬라이더만 적용된다.
 */
export function snapMarkerScreenRadius(style?: SnapMarkerStyle | null): number {
  return SNAP_MARKER_SCREEN_RADIUS_PX * clampedScale(style);
}
