/**
 * 가이드 라인(guide, CAD 의 construction line) 타입.
 *
 * 가이드는 치수 끝점을 정렬 기준에 맞춰 정확히 찍기 위한 참조선이다. 측정값·클래스가
 * 없어 `annotations` 도 `dimensions` 도 아닌 전용 `guides` 테이블에 저장된다.
 * 그래서 `types/dataset.ts` · `types/dimension.ts` 와도 분리되어 있다.
 */

/** 가이드 종류. `public.guide_kind` enum 과 1:1 대응. */
export type GuideKind =
  /** 한 점을 지나 X/Y/Z 축에 평행한 무한 보조선 */
  | 'axis'
  /** 두 점을 잇는 선분 (infinite 면 클라우드 경계까지 연장) */
  | 'segment';

/** `kind === 'axis'` 일 때 선의 방향축. */
export type GuideAxis = 'x' | 'y' | 'z';

/** 월드 좌표 한 점. */
export type GuidePoint = [number, number, number];

export interface GuideGeometry {
  /** axis 는 1개(선이 지나는 점), segment 는 2개. */
  points: GuidePoint[];
  /** `kind === 'axis'` 일 때만 존재하며, 그때는 필수. */
  axis?: GuideAxis;
  /** `kind === 'segment'` 전용. 두 점 너머 클라우드 경계까지 연장할지. */
  infinite?: boolean;
}

export interface Guide {
  id: string;
  sample_id: string;
  kind: GuideKind;
  geometry: GuideGeometry;
  /** 사용자 지정 라벨. null 이면 종류/축 기반 기본 표기를 쓴다. */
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
