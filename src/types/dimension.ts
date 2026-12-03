/**
 * CAD 스타일 치수선(dimension) 타입.
 *
 * 치수는 클래스로 분류되는 라벨이 아니라 계측 보조물이라 `annotations` 가 아닌
 * 전용 `dimensions` 테이블에 저장된다. 그래서 `types/dataset.ts` 의
 * `AnnotationGeometry` union 과도 분리되어 있다.
 */

/** 치수 종류. `public.dimension_kind` enum 과 1:1 대응. */
export type DimensionKind =
  /** 두 점 사이의 실제 3D 거리 */
  | 'aligned'
  /** 두 점의 X/Y/Z 성분 거리 (수평·수직 치수) */
  | 'axis'
  /** 세 점이 이루는 사잇각 (가운데가 꼭짓점) */
  | 'angle';

/** 치수선이 놓이는 축 평면. */
export type DimensionPlane = 'xy' | 'yz' | 'zx';

/** `kind === 'axis'` 일 때 측정할 성분. */
export type DimensionAxis = 'x' | 'y' | 'z';

/** 월드 좌표 한 점. */
export type DimensionPoint = [number, number, number];

/**
 * 치수 텍스트의 위치. `[along, perp]`
 * - along: 치수선 방향 0~1 (0.5 = 중앙)
 * - perp:  치수선에 수직인 월드 단위 추가 오프셋. 0 이면 치수선 바로 위에
 *   얹힌다 (선·화살촉과 겹치지 않도록 렌더러가 기본 높이만큼 띄운다).
 */
export type DimensionTextOffset = [number, number];

/** 텍스트 위치를 지정하지 않은 치수의 기본값 (치수선 중앙 바로 위). */
export const DEFAULT_TEXT_OFFSET: DimensionTextOffset = [0.5, 0];

export interface DimensionGeometry {
  /** 측정 기준점. aligned·axis 는 2개, angle 은 3개(가운데가 꼭짓점). */
  points: DimensionPoint[];
  /** 치수선이 놓이는 축 평면. */
  plane: DimensionPlane;
  /**
   * 평면 내 수직 방향으로 밀어낸 거리(월드 단위, 부호가 방향).
   * `kind === 'angle'` 이면 호의 반지름으로 해석한다.
   *
   * 방향 벡터 자체는 저장하지 않고 평면 법선과 측정 방향의 외적으로 결정론적으로
   * 계산한다 — 같은 지오메트리는 어느 클라이언트에서 열어도 같게 그려진다.
   */
  offset: number;
  /** `kind === 'axis'` 일 때만 존재하며, 그때는 필수. */
  axis?: DimensionAxis;
  /** 생략 시 {@link DEFAULT_TEXT_OFFSET} 로 간주. */
  textOffset?: DimensionTextOffset;
  /**
   * 측정 대상에서 선을 띄우는 간격(월드 단위, ≥0). 선형 치수는 연장선이
   * 측정점에서, 각도는 두 변이 꼭짓점에서 이만큼 떨어져 시작한다.
   * 0 = 측정점에 닿음. 생략하면 렌더 스타일의 CAD 관례 기본값을 쓴다.
   */
  gap?: number;
}

export interface Dimension {
  id: string;
  sample_id: string;
  kind: DimensionKind;
  geometry: DimensionGeometry;
  /** 사용자 지정 라벨. null 이면 계산된 측정값을 표시한다. */
  label: string | null;
  /** 비디오 sample 대비. 포인트 클라우드에서는 항상 null. */
  frame_index: number | null;
  is_hidden: boolean;
  is_locked: boolean;
  sort_order: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/** 표시 단위. 저장은 항상 월드 단위(m 가정)이고 표시할 때만 변환한다. */
/**
 * 표시 단위. `KNOWN_DIMENSION_UNITS`(m·cm·in 등)는 미터 기준으로 환산되고,
 * 그 밖의 문자열은 값 뒤에 접미사로만 붙는다 (자유 입력 허용).
 */
export type DimensionUnit = string;

/** 치수 텍스트 정렬 방식. */
export type DimensionTextMode =
  /** 치수선이 놓인 축 평면에 텍스트를 눕힌다 (도면 느낌) */
  | 'plane'
  /** 항상 카메라를 향한다 */
  | 'billboard';

/** 치수선 양 끝 종결자 모양. */
export type DimensionTerminator = 'arrow' | 'tick';
