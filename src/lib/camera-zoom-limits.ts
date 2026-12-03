/**
 * 3D 메인 뷰의 확대/축소 한계를 % 로 표현한다.
 *
 * 100% = 클라우드를 화면에 맞춘 기본 프레이밍(`fitToView`). 줌 % 는 "맞춤 뷰
 * 높이 ÷ 현재 뷰 높이 × 100" 으로 정의하며 — 200% 면 세계 높이의 절반이
 * 보인다 — 원근·직교 어느 카메라에서나 같은 값을 준다. 최소 % 는 얼마나 멀리
 * 물러날 수 있는지(축소 한계), 최대 % 는 얼마나 가까이 들어갈 수 있는지(확대
 * 한계)를 정한다. 직교 카메라의 zoom 은 1 = 맞춤이므로 % ÷ 100 을 그대로 쓴다.
 */

export interface ZoomLimitsPct {
  /** 축소 한계(%) — 작을수록 더 멀리 물러날 수 있다. */
  minPct: number;
  /** 확대 한계(%) — 클수록 더 가까이 들어갈 수 있다. */
  maxPct: number;
}

/** 종전 하드코딩(맞춤 거리의 1/20 ~ 20배)과 같은 기본값. */
export const DEFAULT_ZOOM_LIMITS: ZoomLimitsPct = {minPct: 5, maxPct: 2000};

/** 표시 설정 슬라이더와 공유하는 허용 범위. */
export const ZOOM_MIN_PCT_RANGE = [1, 100] as const;
export const ZOOM_MAX_PCT_RANGE = [100, 10000] as const;

function fold(
  value: unknown,
  [lo, hi]: readonly [number, number],
  fallback: number
): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(lo, Math.min(hi, value))
    : fallback;
}

/** 저장값/입력값을 허용 범위로 접는다. 범위 정의상 min ≤ 100 ≤ max 가 보장된다. */
export function sanitizeZoomLimits(
  limits?: Partial<ZoomLimitsPct> | null
): ZoomLimitsPct {
  return {
    minPct: fold(limits?.minPct, ZOOM_MIN_PCT_RANGE, DEFAULT_ZOOM_LIMITS.minPct),
    maxPct: fold(limits?.maxPct, ZOOM_MAX_PCT_RANGE, DEFAULT_ZOOM_LIMITS.maxPct),
  };
}

/** OrbitControls 에 적용할 실제 한계값 (원근 거리 + 직교 zoom). */
export interface ZoomDistanceLimits {
  minDistance: number;
  maxDistance: number;
  minZoom: number;
  maxZoom: number;
}

/**
 * `fitDistance` 는 100% 프레이밍에서 원근 카메라가 타깃으로부터 떨어지는
 * 거리다(반경이 아니다 — 시야각에 따라 달라진다). 거리와 배율은 반비례하므로
 * 확대 한계가 최소 거리를, 축소 한계가 최대 거리를 만든다.
 */
export function zoomLimitDistances(
  fitDistance: number,
  limits?: Partial<ZoomLimitsPct> | null
): ZoomDistanceLimits {
  const {minPct, maxPct} = sanitizeZoomLimits(limits);
  const d = Number.isFinite(fitDistance) && fitDistance > 0 ? fitDistance : 1;
  return {
    minDistance: (d * 100) / maxPct,
    maxDistance: (d * 100) / minPct,
    minZoom: minPct / 100,
    maxZoom: maxPct / 100,
  };
}

/**
 * 100% 프레이밍에서 원근 카메라가 타깃으로부터 떨어지는 거리. 시야각이 좁을수록
 * 멀어진다 — 60° 는 반경 r 클라우드를 약 1.73r 에서 담는다. 반경과 혼동하지 말 것:
 * `zoomLimitDistances` 가 받는 값이 이것이다.
 */
export function perspectiveFitDistance(radius: number, fovDeg: number): number {
  const r = Number.isFinite(radius) && radius > 0 ? radius : 1;
  return r / Math.tan((fovDeg * Math.PI) / 360);
}

/**
 * 현재 뷰 높이를 맞춤 대비 줌 % 로 환산한다. 맞춤 뷰 높이는 지름(2r) 이므로
 * 화면에 꽉 찬 상태가 100%, 절반만 보이면 200% 다. 카메라 종류를 묻지 않는
 * 정의라 원근/직교 전환에도 값이 이어진다.
 */
export function zoomPctFromViewHeight(radius: number, viewHeight: number): number {
  const r = Number.isFinite(radius) && radius > 0 ? radius : 1;
  if (!Number.isFinite(viewHeight) || viewHeight <= 0) return 100;
  return ((2 * r) / viewHeight) * 100;
}
