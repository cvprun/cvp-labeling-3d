import {temporal} from 'zundo';
import {create} from 'zustand';

import {DEFAULT_ZOOM_LIMITS} from '@/lib/camera-zoom-limits';
import {DEFAULT_RENDER_STYLE} from '@/lib/dimension-render';
import {DEFAULT_SNAP_SETTINGS, type SnapSettings} from '@/lib/dimension-snap';
import {DEFAULT_GUIDE_STYLE} from '@/lib/guide-render';
import {
  DEFAULT_SNAP_MARKER_STYLE,
  SNAP_MARKER_SCALE_MAX,
  SNAP_MARKER_SCALE_MIN,
} from '@/lib/snap-marker-style';
import type {
  Annotation,
  AnnotationGeometry,
  CuboidGeometry,
  GeometryType,
  Keypoints3DGeometry,
  Point3DGeometry,
  Polygon3DGeometry,
  Polyline3DGeometry,
} from '@/types/dataset';
import type {
  Dimension,
  DimensionGeometry,
  DimensionKind,
  DimensionTerminator,
  DimensionTextMode,
  DimensionUnit,
} from '@/types/dimension';
import type {Guide, GuideGeometry, GuideKind} from '@/types/guide';

export type EditorTool =
  | 'select'
  | 'comment'
  | 'cuboid'
  | 'segment-lasso'
  | 'segment-rect'
  | 'point-3d'
  | 'polyline-3d'
  | 'polygon-3d'
  | 'keypoint-3d'
  // CAD-style measurement (stored outside the annotations table)
  | 'dimension'
  // Guide/construction lines (stored outside the annotations table)
  | 'guide';

/** How a click updates the selection: replace it, add to it (Shift), or
 *  toggle membership (Ctrl/Cmd). */
export type SelectMode = 'replace' | 'add' | 'toggle';

/** How closed shapes are painted: translucent fill vs. outline only. */
export type FillMode = 'fill' | 'outline';
/** Source of object colors: per-class color vs. per-instance hashed hue. */
export type ColorMode = 'class' | 'instance';
/** 3D object tags: always face the camera, or lie flat above the object. */
export type LabelTextMode = 'billboard' | 'horizontal';

/**
 * User display preferences — persisted to localStorage, not undo-tracked. The
 * 2D editor stores its own fields under the same key; saving keeps them.
 */
export interface DisplaySettings {
  objectOpacity: number;
  /** Opacity of the reference grid lines (0–1); higher = more visible. */
  gridOpacity: number;
  showLabels: boolean;
  /** Orientation of 3D object tags — camera-facing sprite or flat-lying plane. */
  labelTextMode: LabelTextMode;
  showComments: boolean;
  fillMode: FillMode;
  colorMode: ColorMode;

  // --- CAD dimensions -------------------------------------------------------
  /** Draw stored dimensions at all. */
  showDimensions: boolean;
  /** Draw W/H/D on the selected cuboid (derived, never stored). */
  showCuboidAutoDimensions: boolean;
  /** Line width in screen pixels — Line2 makes this adjustable. */
  dimensionLineWidth: number;
  /** Text size multiplier over the cloud-radius baseline. */
  dimensionTextSize: number;
  /** Arrowhead size multiplier. */
  dimensionArrowSize: number;
  /** Lay text in the dimension plane, or always face the camera. */
  dimensionTextMode: DimensionTextMode;
  dimensionTerminator: DimensionTerminator;
  /** Let the cloud occlude dimensions instead of drawing them on top. */
  dimensionDepthTest: boolean;
  dimensionUnit: DimensionUnit;
  dimensionPrecision: number;
  /** Which object-snap sources the dimension tool honours. */
  dimensionSnap: SnapSettings;

  // --- Guide lines ----------------------------------------------------------
  /** Draw guide lines at all. */
  showGuides: boolean;
  /** Guide line width in screen pixels. */
  guideLineWidth: number;

  // --- Snap marker ----------------------------------------------------------
  /** Snap marker radius multiplier. */
  snapMarkerScale: number;
  /** Per-kind auto colors, or one fixed color for every marker. */
  snapMarkerColorMode: 'auto' | 'custom';
  /** The fixed color (#rrggbb) used in 'custom' mode. */
  snapMarkerColor: string;

  // --- Camera zoom -----------------------------------------------------------
  /** 3D zoom-out limit in % of the fit framing (smaller = farther away). */
  zoomMinPct: number;
  /** 3D zoom-in limit in % of the fit framing (larger = closer). */
  zoomMaxPct: number;
}

const DEFAULT_RENDER_STYLE_AS_SETTINGS = {
  dimensionLineWidth: DEFAULT_RENDER_STYLE.lineWidth,
  dimensionTextSize: DEFAULT_RENDER_STYLE.textSize,
  dimensionArrowSize: DEFAULT_RENDER_STYLE.arrowSize,
  dimensionTextMode: DEFAULT_RENDER_STYLE.textMode,
  dimensionTerminator: DEFAULT_RENDER_STYLE.terminator,
  dimensionDepthTest: DEFAULT_RENDER_STYLE.depthTest,
  dimensionUnit: DEFAULT_RENDER_STYLE.unit,
  dimensionPrecision: DEFAULT_RENDER_STYLE.precision,
} as const;

/**
 * Product defaults for the display menu. The canvas and the menu fall back to
 * these, so changing a default here changes it everywhere.
 */
export const DISPLAY_DEFAULTS: DisplaySettings = {
  // Cuboid faces stack up along the view ray, so fills stay light.
  objectOpacity: 0.1,
  gridOpacity: 0.35,
  showLabels: true,
  labelTextMode: 'billboard',
  showComments: true,
  fillMode: 'fill',
  colorMode: 'class',
  showDimensions: true,
  showCuboidAutoDimensions: false,
  ...DEFAULT_RENDER_STYLE_AS_SETTINGS,
  dimensionSnap: {...DEFAULT_SNAP_SETTINGS},
  showGuides: true,
  guideLineWidth: DEFAULT_GUIDE_STYLE.lineWidth,
  snapMarkerScale: DEFAULT_SNAP_MARKER_STYLE.scale,
  snapMarkerColorMode: 'auto',
  // 단일 색 모드의 기본값 — 가이드 스냅과 같은 청록.
  snapMarkerColor: '#2dd4bf',
  zoomMinPct: DEFAULT_ZOOM_LIMITS.minPct,
  zoomMaxPct: DEFAULT_ZOOM_LIMITS.maxPct,
};

/** 저장된 숫자 설정을 범위 안으로 접는다 (손상된 localStorage 대비). */
function clamp(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : fallback;
}

const DISPLAY_STORAGE_KEY = 'cvp.annotate.display';

function loadDisplaySettings(): DisplaySettings {
  if (typeof localStorage === 'undefined') return {...DISPLAY_DEFAULTS};
  try {
    const raw = localStorage.getItem(DISPLAY_STORAGE_KEY);
    if (!raw) return {...DISPLAY_DEFAULTS};
    const parsed = JSON.parse(raw) as Partial<DisplaySettings>;
    return {
      objectOpacity:
        typeof parsed.objectOpacity === 'number'
          ? Math.max(0, Math.min(1, parsed.objectOpacity))
          : DISPLAY_DEFAULTS.objectOpacity,
      gridOpacity:
        typeof parsed.gridOpacity === 'number'
          ? Math.max(0, Math.min(1, parsed.gridOpacity))
          : DISPLAY_DEFAULTS.gridOpacity,
      showLabels:
        typeof parsed.showLabels === 'boolean'
          ? parsed.showLabels
          : DISPLAY_DEFAULTS.showLabels,
      labelTextMode: parsed.labelTextMode === 'horizontal' ? 'horizontal' : 'billboard',
      showComments:
        typeof parsed.showComments === 'boolean'
          ? parsed.showComments
          : DISPLAY_DEFAULTS.showComments,
      fillMode: parsed.fillMode === 'outline' ? 'outline' : 'fill',
      colorMode: parsed.colorMode === 'instance' ? 'instance' : 'class',
      showDimensions:
        typeof parsed.showDimensions === 'boolean'
          ? parsed.showDimensions
          : DISPLAY_DEFAULTS.showDimensions,
      showCuboidAutoDimensions:
        typeof parsed.showCuboidAutoDimensions === 'boolean'
          ? parsed.showCuboidAutoDimensions
          : DISPLAY_DEFAULTS.showCuboidAutoDimensions,
      dimensionLineWidth: clamp(
        parsed.dimensionLineWidth,
        1,
        8,
        DISPLAY_DEFAULTS.dimensionLineWidth
      ),
      dimensionTextSize: clamp(
        parsed.dimensionTextSize,
        0.25,
        4,
        DISPLAY_DEFAULTS.dimensionTextSize
      ),
      dimensionArrowSize: clamp(
        parsed.dimensionArrowSize,
        0.25,
        4,
        DISPLAY_DEFAULTS.dimensionArrowSize
      ),
      dimensionTextMode:
        parsed.dimensionTextMode === 'billboard' ? 'billboard' : 'plane',
      dimensionTerminator: parsed.dimensionTerminator === 'tick' ? 'tick' : 'arrow',
      dimensionDepthTest:
        typeof parsed.dimensionDepthTest === 'boolean'
          ? parsed.dimensionDepthTest
          : DISPLAY_DEFAULTS.dimensionDepthTest,
      // 자유 입력 단위: 빈 문자열(숫자만 표시)도 유효하다.
      dimensionUnit:
        typeof parsed.dimensionUnit === 'string'
          ? parsed.dimensionUnit.trim().slice(0, 8)
          : DISPLAY_DEFAULTS.dimensionUnit,
      dimensionPrecision: Math.round(
        clamp(parsed.dimensionPrecision, 0, 6, DISPLAY_DEFAULTS.dimensionPrecision)
      ),
      dimensionSnap: {
        ...DISPLAY_DEFAULTS.dimensionSnap,
        ...(parsed.dimensionSnap ?? {}),
      },
      showGuides:
        typeof parsed.showGuides === 'boolean'
          ? parsed.showGuides
          : DISPLAY_DEFAULTS.showGuides,
      guideLineWidth: clamp(
        parsed.guideLineWidth,
        1,
        8,
        DISPLAY_DEFAULTS.guideLineWidth
      ),
      snapMarkerScale: clamp(
        parsed.snapMarkerScale,
        SNAP_MARKER_SCALE_MIN,
        SNAP_MARKER_SCALE_MAX,
        DISPLAY_DEFAULTS.snapMarkerScale
      ),
      snapMarkerColorMode: parsed.snapMarkerColorMode === 'custom' ? 'custom' : 'auto',
      snapMarkerColor:
        typeof parsed.snapMarkerColor === 'string' &&
        /^#[0-9a-fA-F]{6}$/.test(parsed.snapMarkerColor)
          ? parsed.snapMarkerColor
          : DISPLAY_DEFAULTS.snapMarkerColor,
      zoomMinPct: Math.round(
        clamp(parsed.zoomMinPct, 1, 100, DISPLAY_DEFAULTS.zoomMinPct)
      ),
      zoomMaxPct: Math.round(
        clamp(parsed.zoomMaxPct, 100, 10000, DISPLAY_DEFAULTS.zoomMaxPct)
      ),
    };
  } catch {
    return {...DISPLAY_DEFAULTS};
  }
}

/** 저장된 표시 설정을 객체로 읽는다. 없거나 망가졌으면 빈 객체다. */
function readStoredDisplay(): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(DISPLAY_STORAGE_KEY) ?? '{}'
    );
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/**
 * 표시 설정을 저장한다. 같은 키를 3D · 2D 편집기가 함께 쓰므로 저장된 값을 읽어 자기 필드만 덮어쓴다.
 * 3D 가 저장할 때 2D 에만 있는 설정(눈금자 · 십자선 등)을 지우지 않는다.
 */
function persistDisplaySettings(s: DisplaySettings): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      DISPLAY_STORAGE_KEY,
      JSON.stringify({...readStoredDisplay(), ...s})
    );
  } catch {
    // ignore quota / private-mode write errors
  }
}

function pickDisplay(s: DisplaySettings): DisplaySettings {
  return {
    objectOpacity: s.objectOpacity,
    gridOpacity: s.gridOpacity,
    showLabels: s.showLabels,
    labelTextMode: s.labelTextMode,
    showComments: s.showComments,
    fillMode: s.fillMode,
    colorMode: s.colorMode,
    showDimensions: s.showDimensions,
    showCuboidAutoDimensions: s.showCuboidAutoDimensions,
    dimensionLineWidth: s.dimensionLineWidth,
    dimensionTextSize: s.dimensionTextSize,
    dimensionArrowSize: s.dimensionArrowSize,
    dimensionTextMode: s.dimensionTextMode,
    dimensionTerminator: s.dimensionTerminator,
    dimensionDepthTest: s.dimensionDepthTest,
    dimensionUnit: s.dimensionUnit,
    dimensionPrecision: s.dimensionPrecision,
    dimensionSnap: s.dimensionSnap,
    showGuides: s.showGuides,
    guideLineWidth: s.guideLineWidth,
    snapMarkerScale: s.snapMarkerScale,
    snapMarkerColorMode: s.snapMarkerColorMode,
    snapMarkerColor: s.snapMarkerColor,
    zoomMinPct: s.zoomMinPct,
    zoomMaxPct: s.zoomMaxPct,
  };
}

/**
 * A dimension being edited. Mirrors {@link Dimension} but keeps a local id so a
 * freshly drawn dimension can be selected and dragged before it ever reaches
 * the server (batch replacement reissues every server id on save).
 */
export interface EditorDimension {
  id: string;
  serverId: string | null;
  kind: DimensionKind;
  geometry: DimensionGeometry;
  label: string | null;
  isLocked: boolean;
  isHidden: boolean;
}

/**
 * A guide line being edited. Mirrors {@link Guide} with a local id so a freshly
 * drawn guide can be selected before it reaches the server (batch replacement
 * reissues every server id on save, same as dimensions).
 */
export interface EditorGuide {
  id: string;
  serverId: string | null;
  kind: GuideKind;
  geometry: GuideGeometry;
  label: string | null;
  isLocked: boolean;
  isHidden: boolean;
}

export interface EditorAnnotation {
  id: string;
  serverId: string | null;
  classId: string;
  geometryType: GeometryType;
  geometry: AnnotationGeometry;
  isLocked: boolean;
  isHidden: boolean;
  /**
   * 서버 행의 `frame_index` · `track_id`. 3D 편집기는 쓰지 않고 저장할 때 받은 그대로 돌려보낸다(다른
   * 형식에서 가져온 행의 값을 지우지 않는다). 새로 만든 객체는 null 이다.
   */
  frameIndex?: number | null;
  trackId?: string | null;
}

/**
 * 새 어노테이션 1건의 입력. 서버가 정하는 값(id/serverId)과 프레임 · 트랙은 받지 않고,
 * 잠금 · 숨김은 기본값이 있어 생략할 수 있다.
 */
export type AddAnnotationInput = Omit<
  EditorAnnotation,
  'id' | 'serverId' | 'isLocked' | 'isHidden' | 'frameIndex' | 'trackId'
> &
  Partial<Pick<EditorAnnotation, 'isLocked' | 'isHidden'>>;

function newClientId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `ed_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `ed_${Math.random().toString(36).slice(2, 10)}`;
}

export interface AnnotationEditorState {
  activeTool: EditorTool;
  activeClassId: string | null;
  annotations: EditorAnnotation[];
  selectedIds: string[];
  clipboard: EditorAnnotation[];
  showGrid: boolean;
  /**
   * 3D 지면 그리드가 놓일 높이(월드 좌표, 상방 축 성분). null = 자동(클라우드
   * 바닥). 지면 스냅·박스 지면 정렬이 이 평면을 그대로 지면으로 쓴다. 절대
   * 좌표라 클라우드마다 달라 영속하지 않는다 — 샘플 전환 시 자동으로 리셋.
   */
  gridHeight: number | null;
  objectOpacity: number;
  gridOpacity: number;
  showLabels: boolean;
  labelTextMode: LabelTextMode;
  showComments: boolean;
  fillMode: FillMode;
  colorMode: ColorMode;
  showDimensions: boolean;
  showCuboidAutoDimensions: boolean;
  dimensionLineWidth: number;
  dimensionTextSize: number;
  dimensionArrowSize: number;
  dimensionTextMode: DimensionTextMode;
  dimensionTerminator: DimensionTerminator;
  dimensionDepthTest: boolean;
  dimensionUnit: DimensionUnit;
  dimensionPrecision: number;
  dimensionSnap: SnapSettings;
  showGuides: boolean;
  guideLineWidth: number;
  snapMarkerScale: number;
  snapMarkerColorMode: 'auto' | 'custom';
  snapMarkerColor: string;
  zoomMinPct: number;
  zoomMaxPct: number;
  isDirty: boolean;
  lastSavedAt: number | null;

  /**
   * CAD dimensions. They persist to their own table through a separate RPC, so
   * they carry their own dirty flag — but they share this store (and therefore
   * the undo history) because a user expects one Ctrl+Z to walk back through
   * whatever they last did, dimension or annotation.
   */
  dimensions: EditorDimension[];
  selectedDimensionId: string | null;
  areDimensionsDirty: boolean;

  // Guide lines share the same undo history as annotations and dimensions.
  guides: EditorGuide[];
  selectedGuideId: string | null;
  areGuidesDirty: boolean;

  setTool: (tool: EditorTool) => void;
  setActiveClass: (classId: string | null) => void;
  setShowGrid: (show: boolean) => void;
  setGridHeight: (height: number | null) => void;
  setObjectOpacity: (opacity: number) => void;
  setGridOpacity: (opacity: number) => void;
  setShowLabels: (show: boolean) => void;
  setLabelTextMode: (mode: LabelTextMode) => void;
  setShowComments: (show: boolean) => void;
  setFillMode: (mode: FillMode) => void;
  setColorMode: (mode: ColorMode) => void;
  copySelection: () => void;
  /**
   * Paste the clipboard. With `at` (world coords, e.g. the right-click
   * cursor), the pasted objects are centered there; otherwise they land in
   * place, since clouds carry arbitrary world units and a fixed stack offset
   * means nothing — the copy is moved with the gizmo instead.
   */
  pasteClipboard: (opts?: {at?: {x: number; y: number; z?: number}}) => string[];
  /** PowerPoint-style Ctrl+D: clone the current selection (in place unless an
   *  offset is given), without touching the clipboard. Returns the new ids. */
  duplicateSelection: (offset?: {x: number; y: number; z?: number}) => string[];
  cloneFromPrevious: (source: Annotation[]) => string[];
  addAnnotation: (input: AddAnnotationInput) => string;
  updateAnnotation: (id: string, patch: Partial<EditorAnnotation>) => void;
  deleteAnnotations: (ids: string[]) => void;
  /** Replace the objects' draw order wholesale (the panel's drag-and-drop).
   *  Takes the complete id list in back→front order; ids not present are
   *  appended in their current relative order, so a stale list can't drop
   *  objects. */
  reorderAnnotations: (orderedIds: string[]) => void;
  /** PowerPoint's Arrange commands. The array is back→front, so 'front' moves
   *  the selection to the end and 'back' to the start; the step variants shift
   *  each selected object by one slot. */
  moveAnnotationsOrder: (
    ids: string[],
    mode: 'front' | 'forward' | 'backward' | 'back'
  ) => void;
  selectAnnotation: (id: string, mode?: SelectMode) => void;
  /** Replace the whole selection (range-select, select-all, etc.). */
  setSelection: (ids: string[]) => void;
  clearSelection: () => void;
  toggleVisibility: (id: string) => void;
  toggleLock: (id: string) => void;
  /** Batch lock/hide for the multi-select panel actions. */
  setLockMany: (ids: string[], locked: boolean) => void;
  setHiddenMany: (ids: string[], hidden: boolean) => void;
  /** Flag unsaved changes that live outside the annotations array (e.g. 3D
   * point-cloud segmentation painted directly onto the canvas labels buffer). */
  markDirty: () => void;
  loadAnnotations: (annotations: Annotation[]) => void;
  markSaved: (timestamp: number, persisted: EditorAnnotation[]) => void;

  // --- CAD dimensions -------------------------------------------------------
  /**
   * Patch any of the dimension display settings and persist them. A single
   * patch setter beats a dozen near-identical ones, and the menu already works
   * in terms of 'change this one field'.
   */
  setDimensionDisplay: (patch: Partial<DisplaySettings>) => void;
  loadDimensions: (dimensions: Dimension[]) => void;
  /** Append a dimension and return its local id. */
  addDimension: (
    kind: DimensionKind,
    geometry: DimensionGeometry,
    label?: string | null
  ) => string;
  /** Replace a dimension's geometry (offset drag, vertex drag, text drag). */
  setDimensionGeometry: (id: string, geometry: DimensionGeometry) => void;
  /** Patch the non-geometric fields. */
  updateDimension: (
    id: string,
    patch: Partial<Pick<EditorDimension, 'label' | 'isLocked' | 'isHidden'>>
  ) => void;
  removeDimension: (id: string) => void;
  selectDimension: (id: string | null) => void;
  markDimensionsSaved: (persisted: EditorDimension[]) => void;
  loadGuides: (guides: Guide[]) => void;
  /** Append a guide and return its local id. */
  addGuide: (kind: GuideKind, geometry: GuideGeometry, label?: string | null) => string;
  /** Replace a guide's geometry (endpoint/coordinate edit). */
  setGuideGeometry: (id: string, geometry: GuideGeometry) => void;
  /** Patch the non-geometric fields. */
  updateGuide: (
    id: string,
    patch: Partial<Pick<EditorGuide, 'label' | 'isLocked' | 'isHidden'>>
  ) => void;
  removeGuide: (id: string) => void;
  selectGuide: (id: string | null) => void;
  markGuidesSaved: (persisted: EditorGuide[]) => void;
  resetEditor: () => void;
}

const INITIAL_STATE = {
  activeTool: 'select' as EditorTool,
  activeClassId: null as string | null,
  annotations: [] as EditorAnnotation[],
  selectedIds: [] as string[],
  clipboard: [] as EditorAnnotation[],
  showGrid: false,
  gridHeight: null as number | null,
  ...DISPLAY_DEFAULTS,
  isDirty: false,
  lastSavedAt: null as number | null,
  dimensions: [] as EditorDimension[],
  selectedDimensionId: null as string | null,
  areDimensionsDirty: false,
  guides: [] as EditorGuide[],
  selectedGuideId: null as string | null,
  areGuidesDirty: false,
};

function offsetGeometry(
  type: GeometryType,
  geometry: AnnotationGeometry,
  dx: number,
  dy: number,
  dz: number
): AnnotationGeometry {
  if (type === 'cuboid') {
    const g = geometry as CuboidGeometry;
    return {
      ...g,
      position: [g.position[0] + dx, g.position[1] + dy, g.position[2] + dz],
    };
  }
  if (type === 'point_3d') {
    const g = geometry as Point3DGeometry;
    return {x: g.x + dx, y: g.y + dy, z: g.z + dz};
  }
  if (type === 'polyline_3d') {
    const g = geometry as Polyline3DGeometry;
    return {
      points: g.points.map(
        ([x, y, z]) => [x + dx, y + dy, z + dz] as [number, number, number]
      ),
    };
  }
  if (type === 'polygon_3d') {
    const g = geometry as Polygon3DGeometry;
    return {
      exterior: g.exterior.map(
        ([x, y, z]) => [x + dx, y + dy, z + dz] as [number, number, number]
      ),
    };
  }
  if (type === 'keypoints_3d') {
    const g = geometry as Keypoints3DGeometry;
    return {
      ...g,
      nodes: g.nodes.map(n => ({...n, x: n.x + dx, y: n.y + dy, z: n.z + dz})),
    };
  }
  return geometry;
}

interface Bounds {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

/** Axis-aligned bounds of a single geometry, or null for shapeless types. */
function geometryBounds(
  type: GeometryType,
  geometry: AnnotationGeometry
): Bounds | null {
  const fromPoints = (pts: Array<[number, number, number]>): Bounds | null => {
    if (pts.length === 0) return null;
    const xs = pts.map(p => p[0]);
    const ys = pts.map(p => p[1]);
    const zs = pts.map(p => p[2]);
    return {
      minX: Math.min(...xs),
      minY: Math.min(...ys),
      minZ: Math.min(...zs),
      maxX: Math.max(...xs),
      maxY: Math.max(...ys),
      maxZ: Math.max(...zs),
    };
  };
  if (type === 'cuboid') {
    const g = geometry as CuboidGeometry;
    // Rotation-agnostic: the center is what paste/duplicate need, and half the
    // (unrotated) extent on each side keeps min/max symmetric around it.
    const [px, py, pz] = g.position;
    const [hx, hy, hz] = g.dimensions.map(d => d / 2);
    return {
      minX: px - hx,
      minY: py - hy,
      minZ: pz - hz,
      maxX: px + hx,
      maxY: py + hy,
      maxZ: pz + hz,
    };
  }
  if (type === 'point_3d') {
    const g = geometry as Point3DGeometry;
    return {minX: g.x, minY: g.y, minZ: g.z, maxX: g.x, maxY: g.y, maxZ: g.z};
  }
  if (type === 'polyline_3d') {
    return fromPoints((geometry as Polyline3DGeometry).points);
  }
  if (type === 'polygon_3d') {
    return fromPoints((geometry as Polygon3DGeometry).exterior);
  }
  if (type === 'keypoints_3d') {
    return fromPoints(
      (geometry as Keypoints3DGeometry).nodes.map(n => [n.x, n.y, n.z])
    );
  }
  return null;
}

/** Combined bounds across a set of annotations, or null when none are measurable. */
function clipboardBounds(items: EditorAnnotation[]): Bounds | null {
  let acc: Bounds | null = null;
  for (const a of items) {
    const b = geometryBounds(a.geometryType, a.geometry);
    if (!b) continue;
    acc = acc
      ? {
          minX: Math.min(acc.minX, b.minX),
          minY: Math.min(acc.minY, b.minY),
          minZ: Math.min(acc.minZ, b.minZ),
          maxX: Math.max(acc.maxX, b.maxX),
          maxY: Math.max(acc.maxY, b.maxY),
          maxZ: Math.max(acc.maxZ, b.maxZ),
        }
      : b;
  }
  return acc;
}

/** undo 기록에 남기는 최대 단계 수. */
const HISTORY_LIMIT = 50;

function fromServer(annotation: Annotation): EditorAnnotation {
  return {
    id: annotation.id,
    serverId: annotation.id,
    classId: annotation.class_id,
    geometryType: annotation.geometry_type,
    geometry: annotation.geometry,
    isLocked: annotation.is_locked,
    isHidden: annotation.is_hidden,
    frameIndex: annotation.frame_index,
    trackId: annotation.track_id,
  };
}

function fromServerDimension(dimension: Dimension): EditorDimension {
  return {
    id: dimension.id,
    serverId: dimension.id,
    kind: dimension.kind,
    geometry: dimension.geometry,
    label: dimension.label,
    isLocked: dimension.is_locked,
    isHidden: dimension.is_hidden,
  };
}

function fromServerGuide(guide: Guide): EditorGuide {
  return {
    id: guide.id,
    serverId: guide.id,
    kind: guide.kind,
    geometry: guide.geometry,
    label: guide.label,
    isLocked: guide.is_locked,
    isHidden: guide.is_hidden,
  };
}

export const useAnnotationEditor = create<AnnotationEditorState>()(
  temporal(
    (set, get) => ({
      ...INITIAL_STATE,
      ...loadDisplaySettings(),

      setTool: tool => set({activeTool: tool, selectedIds: []}),
      setActiveClass: classId => set({activeClassId: classId}),
      setShowGrid: show => set({showGrid: show}),
      setGridHeight: height =>
        set({
          gridHeight:
            typeof height === 'number' && Number.isFinite(height) ? height : null,
        }),
      setObjectOpacity: opacity => {
        set({objectOpacity: Math.max(0, Math.min(1, opacity))});
        persistDisplaySettings(pickDisplay(get()));
      },
      setGridOpacity: opacity => {
        set({gridOpacity: Math.max(0, Math.min(1, opacity))});
        persistDisplaySettings(pickDisplay(get()));
      },
      setShowLabels: show => {
        set({showLabels: show});
        persistDisplaySettings(pickDisplay(get()));
      },
      setLabelTextMode: mode => {
        set({labelTextMode: mode});
        persistDisplaySettings(pickDisplay(get()));
      },
      setShowComments: show => {
        set({showComments: show});
        persistDisplaySettings(pickDisplay(get()));
      },
      setFillMode: mode => {
        set({fillMode: mode});
        persistDisplaySettings(pickDisplay(get()));
      },
      setColorMode: mode => {
        set({colorMode: mode});
        persistDisplaySettings(pickDisplay(get()));
      },
      copySelection: () =>
        set(state => ({
          clipboard: state.annotations.filter(a => state.selectedIds.includes(a.id)),
        })),

      pasteClipboard: opts => {
        const current = get();
        if (current.clipboard.length === 0) return [];

        const at = opts?.at;
        const bounds = clipboardBounds(current.clipboard);
        // Clouds carry arbitrary world units (a room and a city both frame the
        // same on screen), so a paste with no target lands in place and is
        // moved with the gizmo instead.
        let dx = 0;
        let dy = 0;
        let dz = 0;
        if (at && bounds) {
          // Center the pasted objects on the target point (e.g. the cursor).
          dx = at.x - (bounds.minX + bounds.maxX) / 2;
          dy = at.y - (bounds.minY + bounds.maxY) / 2;
          if (at.z !== undefined) dz = at.z - (bounds.minZ + bounds.maxZ) / 2;
        }

        const newIds: string[] = [];
        const copies = current.clipboard.map(src => {
          const id = newClientId();
          newIds.push(id);
          return {
            ...src,
            id,
            serverId: null,
            geometry: offsetGeometry(src.geometryType, src.geometry, dx, dy, dz),
          };
        });
        set(state => ({
          annotations: [...state.annotations, ...copies],
          selectedIds: newIds,
          isDirty: true,
        }));
        return newIds;
      },

      duplicateSelection: offset => {
        const current = get();
        const sources = current.annotations.filter(a =>
          current.selectedIds.includes(a.id)
        );
        if (sources.length === 0) return [];
        // As with paste, a duplicate lands in place unless the caller asks for
        // a delta.
        const dx = offset?.x ?? 0;
        const dy = offset?.y ?? 0;
        const dz = offset?.z ?? 0;
        const newIds: string[] = [];
        const copies = sources.map(src => {
          const id = newClientId();
          newIds.push(id);
          return {
            ...src,
            id,
            serverId: null,
            geometry: offsetGeometry(src.geometryType, src.geometry, dx, dy, dz),
          };
        });
        set(state => ({
          annotations: [...state.annotations, ...copies],
          selectedIds: newIds,
          isDirty: true,
        }));
        return newIds;
      },

      cloneFromPrevious: source => {
        if (source.length === 0) return [];
        const newIds: string[] = [];
        const clones: EditorAnnotation[] = source.map(a => {
          const id = newClientId();
          newIds.push(id);
          return {
            id,
            serverId: null,
            classId: a.class_id,
            geometryType: a.geometry_type,
            geometry: a.geometry,
            isLocked: false,
            isHidden: false,
            frameIndex: null,
            trackId: null,
          };
        });
        set(state => ({
          annotations: [...state.annotations, ...clones],
          selectedIds: newIds,
          isDirty: true,
        }));
        return newIds;
      },

      addAnnotation: input => {
        const id = newClientId();
        const next: EditorAnnotation = {
          id,
          serverId: null,
          classId: input.classId,
          geometryType: input.geometryType,
          geometry: input.geometry,
          isLocked: input.isLocked ?? false,
          isHidden: input.isHidden ?? false,
          frameIndex: null,
          trackId: null,
        };
        // Drawing tools stay armed after placing a shape for rapid placement.
        set(state => ({
          annotations: [...state.annotations, next],
          selectedIds: [id],
          isDirty: true,
        }));
        return id;
      },

      updateAnnotation: (id, patch) =>
        set(state => ({
          annotations: state.annotations.map(a => (a.id === id ? {...a, ...patch} : a)),
          isDirty: true,
        })),

      deleteAnnotations: ids =>
        set(state => ({
          annotations: state.annotations.filter(a => !ids.includes(a.id)),
          selectedIds: state.selectedIds.filter(id => !ids.includes(id)),
          isDirty: true,
        })),

      reorderAnnotations: orderedIds =>
        set(state => {
          const byId = new Map(state.annotations.map(a => [a.id, a] as const));
          const next: EditorAnnotation[] = [];
          const taken = new Set<string>();
          for (const id of orderedIds) {
            const a = byId.get(id);
            if (!a || taken.has(id)) continue;
            taken.add(id);
            next.push(a);
          }
          // Anything the caller didn't mention (a filtered-out row, a stale
          // list) keeps its place at the back rather than vanishing.
          for (const a of state.annotations) {
            if (!taken.has(a.id)) next.push(a);
          }
          if (next.length === state.annotations.length) {
            const unchanged = next.every((a, i) => a === state.annotations[i]);
            if (unchanged) return {};
          }
          return {annotations: next, isDirty: true};
        }),

      moveAnnotationsOrder: (ids, mode) =>
        set(state => {
          const moving = new Set(ids);
          if (moving.size === 0) return {};
          const list = [...state.annotations];
          if (mode === 'front' || mode === 'back') {
            // Stable partition: the moved objects keep their relative order and
            // land together at one end.
            const picked = list.filter(a => moving.has(a.id));
            const rest = list.filter(a => !moving.has(a.id));
            if (picked.length === 0) return {};
            const next = mode === 'front' ? [...rest, ...picked] : [...picked, ...rest];
            return next.every((a, i) => a === state.annotations[i])
              ? {}
              : {annotations: next, isDirty: true};
          }
          // One-slot step. Walking from the destination end means a run of
          // selected objects shifts as a block instead of collapsing into each
          // other, and a selected object never swaps past another selected one.
          let moved = false;
          if (mode === 'forward') {
            for (let i = list.length - 2; i >= 0; i--) {
              if (moving.has(list[i].id) && !moving.has(list[i + 1].id)) {
                [list[i], list[i + 1]] = [list[i + 1], list[i]];
                moved = true;
              }
            }
          } else {
            for (let i = 1; i < list.length; i++) {
              if (moving.has(list[i].id) && !moving.has(list[i - 1].id)) {
                [list[i], list[i - 1]] = [list[i - 1], list[i]];
                moved = true;
              }
            }
          }
          return moved ? {annotations: list, isDirty: true} : {};
        }),

      selectAnnotation: (id, mode = 'replace') =>
        set(state => {
          if (mode === 'add') {
            return state.selectedIds.includes(id)
              ? {}
              : {selectedIds: [...state.selectedIds, id]};
          }
          if (mode === 'toggle') {
            if (state.selectedIds.includes(id)) {
              return {selectedIds: state.selectedIds.filter(x => x !== id)};
            }
            return {selectedIds: [...state.selectedIds, id]};
          }
          return {selectedIds: [id]};
        }),

      setSelection: ids => set({selectedIds: [...ids]}),

      clearSelection: () => set({selectedIds: []}),

      toggleVisibility: id =>
        set(state => ({
          annotations: state.annotations.map(a =>
            a.id === id ? {...a, isHidden: !a.isHidden} : a
          ),
          isDirty: true,
        })),

      toggleLock: id =>
        set(state => ({
          annotations: state.annotations.map(a =>
            a.id === id ? {...a, isLocked: !a.isLocked} : a
          ),
          isDirty: true,
        })),

      setLockMany: (ids, locked) =>
        set(state => {
          const sel = new Set(ids);
          return {
            annotations: state.annotations.map(a =>
              sel.has(a.id) ? {...a, isLocked: locked} : a
            ),
            isDirty: true,
          };
        }),

      setHiddenMany: (ids, hidden) =>
        set(state => {
          const sel = new Set(ids);
          return {
            annotations: state.annotations.map(a =>
              sel.has(a.id) ? {...a, isHidden: hidden} : a
            ),
            isDirty: true,
          };
        }),

      markDirty: () => set({isDirty: true}),

      loadAnnotations: annotations => {
        set({
          annotations: annotations.map(fromServer),
          selectedIds: [],
          isDirty: false,
        });
        clearHistory();
      },

      markSaved: (timestamp, persisted) =>
        set({
          annotations: persisted,
          lastSavedAt: timestamp,
          isDirty: false,
        }),

      // --- CAD dimensions -----------------------------------------------------

      setDimensionDisplay: patch => {
        set(patch as Partial<AnnotationEditorState>);
        persistDisplaySettings(pickDisplay(get()));
      },

      loadDimensions: dimensions => {
        set({
          dimensions: dimensions.map(fromServerDimension),
          selectedDimensionId: null,
          areDimensionsDirty: false,
        });
        // Loading is not an undoable edit; drop whatever history preceded it.
        clearHistory();
      },

      addDimension: (kind, geometry, label = null) => {
        const id = crypto.randomUUID();
        set(state => ({
          dimensions: [
            ...state.dimensions,
            {
              id,
              serverId: null,
              kind,
              geometry,
              label,
              isLocked: false,
              isHidden: false,
            },
          ],
          selectedDimensionId: id,
          areDimensionsDirty: true,
        }));
        return id;
      },

      setDimensionGeometry: (id, geometry) =>
        set(state => {
          const target = state.dimensions.find(d => d.id === id);
          // Locked dimensions can be selected but not reshaped.
          if (!target || target.isLocked) return state;
          return {
            dimensions: state.dimensions.map(d => (d.id === id ? {...d, geometry} : d)),
            areDimensionsDirty: true,
          };
        }),

      updateDimension: (id, patch) =>
        set(state => ({
          dimensions: state.dimensions.map(d => (d.id === id ? {...d, ...patch} : d)),
          areDimensionsDirty: true,
        })),

      removeDimension: id =>
        set(state => {
          const target = state.dimensions.find(d => d.id === id);
          if (!target || target.isLocked) return state;
          return {
            dimensions: state.dimensions.filter(d => d.id !== id),
            selectedDimensionId:
              state.selectedDimensionId === id ? null : state.selectedDimensionId,
            areDimensionsDirty: true,
          };
        }),

      selectDimension: id => set({selectedDimensionId: id}),

      markDimensionsSaved: persisted =>
        set(state => {
          // Batch replacement reissues every id, so keep the selection by
          // position (order is preserved) rather than by the now-stale id.
          const i = state.dimensions.findIndex(d => d.id === state.selectedDimensionId);
          return {
            dimensions: persisted,
            selectedDimensionId:
              i >= 0 && i < persisted.length ? persisted[i].id : null,
            areDimensionsDirty: false,
          };
        }),

      // --- Guide lines --------------------------------------------------------

      loadGuides: guides => {
        set({
          guides: guides.map(fromServerGuide),
          selectedGuideId: null,
          areGuidesDirty: false,
        });
        // Loading is not an undoable edit; drop whatever history preceded it.
        clearHistory();
      },

      addGuide: (kind, geometry, label = null) => {
        const id = crypto.randomUUID();
        set(state => ({
          guides: [
            ...state.guides,
            {
              id,
              serverId: null,
              kind,
              geometry,
              label,
              isLocked: false,
              isHidden: false,
            },
          ],
          selectedGuideId: id,
          areGuidesDirty: true,
        }));
        return id;
      },

      setGuideGeometry: (id, geometry) =>
        set(state => {
          const target = state.guides.find(g => g.id === id);
          // Locked guides can be selected but not reshaped.
          if (!target || target.isLocked) return state;
          return {
            guides: state.guides.map(g => (g.id === id ? {...g, geometry} : g)),
            areGuidesDirty: true,
          };
        }),

      updateGuide: (id, patch) =>
        set(state => ({
          guides: state.guides.map(g => (g.id === id ? {...g, ...patch} : g)),
          areGuidesDirty: true,
        })),

      removeGuide: id =>
        set(state => {
          const target = state.guides.find(g => g.id === id);
          if (!target || target.isLocked) return state;
          return {
            guides: state.guides.filter(g => g.id !== id),
            selectedGuideId:
              state.selectedGuideId === id ? null : state.selectedGuideId,
            areGuidesDirty: true,
          };
        }),

      selectGuide: id => set({selectedGuideId: id}),

      markGuidesSaved: persisted =>
        set(state => {
          // Keep the selection by position after ids are reissued on save.
          const i = state.guides.findIndex(g => g.id === state.selectedGuideId);
          return {
            guides: persisted,
            selectedGuideId: i >= 0 && i < persisted.length ? persisted[i].id : null,
            areGuidesDirty: false,
          };
        }),

      resetEditor: () => {
        // Preserve user display preferences across sample changes.
        set({...INITIAL_STATE, ...pickDisplay(get())});
        clearHistory();
      },
    }),
    {
      // Dimensions ride the same history as annotations so one Ctrl+Z walks
      // back through the user's last edit regardless of which kind it was.
      partialize: state => ({
        annotations: state.annotations,
        dimensions: state.dimensions,
        guides: state.guides,
      }),
      limit: HISTORY_LIMIT,
      equality: (a, b) =>
        a.annotations === b.annotations &&
        a.dimensions === b.dimensions &&
        a.guides === b.guides,
    }
  )
);

/** 기록을 비운다. */
function clearHistory(): void {
  useAnnotationEditor.temporal.getState().clear();
}
