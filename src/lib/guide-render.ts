/**
 * 가이드 라인을 three.js 씬 객체로 조립한다.
 *
 * 치수(dimension-render)와 같은 이유로 HTML 오버레이가 아닌 씬 객체로 그린다 —
 * 도킹된 직교 미니뷰와 `captureSnapshot()` 결과물에 그대로 남는다. 좌표 계산은
 * `guide-geometry.ts`(three.js 비의존)가 맡고, fat-line 인프라(`loadLineModules`·
 * `setLineResolution`·`clearDimensionGroup`)는 `dimension-render.ts` 의 것을 재사용한다.
 */

import type {LineMaterialInstance, LineModules} from '@/lib/dimension-render';
import {guideLayout, type Bounds} from '@/lib/guide-geometry';
import type {GuideGeometry, GuideKind} from '@/types/guide';

// 재-export 로 캔버스가 dimension-render 와 guide-render 를 섞어 import 하지 않게 한다.
export {
  clearDimensionGroup as clearGuideGroup,
  loadLineModules,
  setLineResolution,
  type LineMaterialInstance,
  type LineModules,
} from '@/lib/dimension-render';

// ---------------------------------------------------------------------------
// 스타일
// ---------------------------------------------------------------------------

/** 사용자가 표시 설정에서 조절하는 가이드 렌더 파라미터. */
export interface GuideRenderStyle {
  /** 선 굵기(화면 픽셀). `LineMaterial` 이 화면 고정 굵기를 지원한다. */
  lineWidth: number;
}

export const DEFAULT_GUIDE_STYLE: GuideRenderStyle = {
  lineWidth: 1.5,
};

/** 가이드 하나의 표시 상태. 색상만 바꾸고 형상은 동일하다. */
export interface GuideVisualState {
  selected?: boolean;
  hovered?: boolean;
}

/**
 * 렌더러가 필요로 하는 최소 필드. 서버 행({@link Guide})과 편집 중인 항목
 * (`EditorGuide`) 양쪽이 이 모양을 만족한다.
 */
export interface RenderableGuide {
  id: string;
  kind: GuideKind;
  geometry: GuideGeometry;
  label: string | null;
  isLocked?: boolean;
  isHidden?: boolean;
}

// 치수(노랑)와 뚜렷이 구분되도록 가이드는 청록 계열로 그린다. 선택 하이라이트는
// 치수와 같은 하늘색을 써서 "선택됨" 의미를 일관되게 유지한다.
const COLOR_BASE = 0x2dd4bf; // teal-400
const COLOR_HOVER = 0x99f6e4; // teal-200
const COLOR_SELECTED = 0x38bdf8; // sky-400 (치수 선택색과 동일)
const COLOR_LOCKED = 0x94a3b8; // slate-400

/** 상태·잠금에 따른 가이드 색상. (순수 함수 — 단위 테스트 대상) */
export function guideColorFor(
  guide: Pick<RenderableGuide, 'isLocked'>,
  state: GuideVisualState
): number {
  if (state.selected) return COLOR_SELECTED;
  if (state.hovered) return COLOR_HOVER;
  if (guide.isLocked) return COLOR_LOCKED;
  return COLOR_BASE;
}

/**
 * 클라우드 크기에 비례한 점선 대시 길이(월드 단위).
 *
 * 대시는 선을 따라 월드 단위로 반복되므로, 클라우드가 크든 작든 대시 개수가
 * 비슷해 보이도록 반경에 비례시킨다. (순수 함수 — 단위 테스트 대상)
 */
export function dashParamsForRadius(radius: number): {
  dashSize: number;
  gapSize: number;
} {
  const base = Math.max(0.02, radius);
  return {dashSize: base * 0.03, gapSize: base * 0.02};
}

// ---------------------------------------------------------------------------
// 가이드 객체 조립
// ---------------------------------------------------------------------------

export interface BuildGuideResult {
  group: import('three').Group;
  /** 렌더 직전 `resolution` 을 갱신해야 하는 재질들. */
  materials: LineMaterialInstance[];
}

/**
 * 가이드 하나를 그리는 three.js 그룹을 만든다. 퇴화(방향이 정해지지 않음)면 null.
 *
 * 그룹과 자식 선에 `userData.guideId` 를 심어 레이캐스팅에서 역참조할 수 있게 한다.
 */
export function buildGuideObject(
  THREE: typeof import('three'),
  lines: LineModules,
  guide: RenderableGuide,
  opts: {
    bounds: Bounds;
    radius: number;
    render?: GuideRenderStyle;
    state?: GuideVisualState;
  }
): BuildGuideResult | null {
  const layout = guideLayout(guide, opts.bounds);
  if (!layout) return null;

  const render = opts.render ?? DEFAULT_GUIDE_STYLE;
  const color = guideColorFor(guide, opts.state ?? {});
  const {dashSize, gapSize} = dashParamsForRadius(opts.radius);

  const group = new THREE.Group();
  group.userData.guideId = guide.id;

  const [a, b] = layout.points;
  const geometry = new lines.LineGeometry();
  geometry.setPositions([a[0], a[1], a[2], b[0], b[1], b[2]]);

  const material = new lines.LineMaterial({
    color,
    linewidth: render.lineWidth,
    transparent: true,
    opacity: 0.9,
    // 참조선임을 알리는 점선. Line2 의 대시는 computeLineDistances() 가 있어야 한다.
    dashed: true,
    dashSize,
    gapSize,
    // 가이드는 클라우드에 가려지지 않고 항상 앞에 보이는 편이 정렬 기준으로 쓰기 좋다.
    depthTest: false,
    depthWrite: false,
  });

  const line = new lines.Line2(geometry, material);
  line.computeLineDistances();
  line.userData.guideId = guide.id;
  group.add(line);

  return {group, materials: [material]};
}
