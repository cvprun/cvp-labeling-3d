import {
  type ForwardedRef,
  forwardRef,
  Fragment,
  type ReactNode,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';

import {Loader2} from 'lucide-react';

import type {CanvasContextMenuState} from '@/components/CanvasContextMenu';
import {useEditorI18n} from '@/i18n/useEditorI18n';
import {annotationColor, classColor} from '@/lib/annotation-color';
import {
  perspectiveFitDistance,
  zoomLimitDistances,
  zoomPctFromViewHeight,
  type ZoomDistanceLimits,
  type ZoomLimitsPct,
} from '@/lib/camera-zoom-limits';
import {scalarToRgb} from '@/lib/colormap';
import {
  autoPlaneFor,
  dominantAxis,
  offsetDirection,
  planeForNormal,
  planeNormal,
} from '@/lib/dimension-geometry';
import {
  buildDimensionObject,
  clearDimensionGroup,
  cuboidAutoDimensions,
  DEFAULT_RENDER_STYLE,
  type DimensionRenderStyle,
  type DimensionTextFacing,
  loadLineModules,
  type LineMaterialInstance,
  type RenderableDimension,
  setLineResolution,
  updateTextFacing,
} from '@/lib/dimension-render';
import {
  cuboidSnapPoints,
  DEFAULT_SNAP_SETTINGS,
  filterBySettings,
  pickBestSnap,
  planeNormalFrom,
  resolvePlacementPoint,
  type SnapCandidate,
  type SnapSettings,
  vertexSnapPoints,
} from '@/lib/dimension-snap';
import {useHostFunctions} from '@/host/hooks';
import {formatBytes} from '@/lib/format';
import {
  buildGuideObject,
  clearGuideGroup,
  DEFAULT_GUIDE_STYLE,
  type GuideRenderStyle,
  type RenderableGuide,
} from '@/lib/guide-render';
import {closestPointOnGuidesToCursor, guideDiscreteSnaps} from '@/lib/guide-snap';
import {layoutSkeleton3D, skeletonFromSettings} from '@/lib/keypoint-skeleton';
import {cycleVisibility, nodeVisibility} from '@/lib/keypoint-visibility';
import {
  AxisOrbitDrag,
  DEFAULT_CONTINUOUS_ROTATION,
  DEFAULT_ORBIT_PIVOT_MODE,
  FreeOrbitDrag,
  isOrbitLockAxis,
  ORBIT_LOCK_AXIS_VECTORS,
  SphericalOrbitDrag,
  SweepTracker,
  type OrbitLockAxis,
  type OrbitPivotMode,
} from '@/lib/orbit-drag';
import {createPlacementClickGate} from '@/lib/placement-click-gate';
import {createPlacementSession} from '@/lib/placement-session';
import type {AutoSegmentParams} from '@/lib/point-cloud-autoseg';
import {autoSegmentOffThread} from '@/lib/point-cloud-autoseg-worker-proxy';
import {pointsInCuboid, resolveCuboidPaintClassId} from '@/lib/point-cloud-cuboid';
import {footprintStats} from '@/lib/point-cloud-ground';
import {
  createSegHistory,
  hexToRgbFloat,
  isNearSurfaceDepth,
  maskToRle,
  pointInPolygon,
  pushSegPatch,
  redoSegPatch,
  rleToMask,
  undoSegPatch,
} from '@/lib/point-cloud-segmentation';
import {sampleTextureColors} from '@/lib/point-cloud-texture';
import {projectToUv, solveCameraMatrix} from '@/lib/point-cloud-uv-registration';
import {
  computeVisibilityMask,
  type SegVisibilityMode,
} from '@/lib/point-cloud-visibility';
import type {ParsedPointCloud} from '@/lib/point-cloud-parse';
import {parsePointCloudOffThread} from '@/lib/point-cloud-worker-proxy';
import {
  clampMarkerWorldSize,
  createPointMarker,
  type PointMarkerVariant,
  popPointMarker,
} from '@/lib/point-marker';
import {fetchRange} from '@/lib/range-fetch';
import type {SampleDownloadProgress} from '@/host/host';
import {isRegistrationSolvable, type TextureRegistration} from '@/lib/sample-meta';
import {isVirtualId} from '@/lib/sequence-frames';
import {
  snapMarkerColor,
  snapMarkerRadius,
  snapMarkerScreenRadius,
  type SnapMarkerStyle,
} from '@/lib/snap-marker-style';
import {applyGizmoStyle} from '@/lib/transform-gizmo-style';
import {cn} from '@/ui/cn';
import {
  type ColorMode,
  DISPLAY_DEFAULTS,
  type EditorAnnotation,
  type EditorTool,
  type FillMode,
  type LabelTextMode,
  type SelectMode,
} from '@/store/annotation-editor';
import type {
  ClassDef,
  CuboidGeometry,
  Issue,
  Keypoints3DGeometry,
  Point3DGeometry,
  PointSegmentationGeometry,
  Polygon3DGeometry,
  Polyline3DGeometry,
} from '@/types/dataset';
import type {
  DimensionAxis,
  DimensionGeometry,
  DimensionKind,
  DimensionPlane,
} from '@/types/dimension';
import type {GuideAxis, GuideGeometry, GuideKind} from '@/types/guide';

import IssueMarkers3DOverlay, {
  type CommentDraft3D,
  type ProjectedPoint,
} from '@/components/IssueMarkers3DOverlay';
import OrbitFeedbackOverlay, {
  type OrbitFeedback,
} from '@/components/OrbitFeedbackOverlay';
import ViewportGizmo, {type ProjectionMode} from '@/components/ViewportGizmo';

/** Stable fallback for the optional issue-overlay callbacks (a fresh arrow per
 *  render would defeat the overlay's memo). */
const noop = () => {};

/** A persisted point-segmentation annotation as fed into / out of the canvas. */
export interface SegmentationEntry {
  classId: string;
  geometry: PointSegmentationGeometry;
}

/** Point coloring modes: raw RGB, class labels, scalar colormaps, or texture. */
export type PointCloudColorView = 'rgb' | 'label' | 'height' | 'intensity' | 'texture';

/** Streaming LOD carries rgb/height/intensity only; label/texture show RGB. */
function toLodColorView(
  view: PointCloudColorView
): import('@/lib/point-cloud-lod-runtime').CvpoColorView {
  return view === 'height' || view === 'intensity' ? view : 'rgb';
}

/** A world-space marker rendered over the cloud (registration correspondences). */
export interface WorldMarker {
  position: [number, number, number];
  /** CSS color string (hex/rgb/hsl) for the marker sphere. */
  color: string;
  /** Emphasize as the point currently awaiting its pixel (larger + halo). */
  pending?: boolean;
}

/** Cloud facts surfaced to the editor once a file finishes building. */
export interface PointCloudInfo {
  pointCount: number;
  hasColors: boolean;
  hasIntensity: boolean;
  /** LAS files may carry per-point ASPRS classification codes. */
  hasClassification: boolean;
  /** PLY files may carry per-point texture coordinates (s/t, u/v). */
  hasUv: boolean;
  /** Bounding-sphere radius (world units) — seeds auto-segment grid defaults. */
  boundingRadius: number;
}

/** Compact point-count label for the LOD indicator: 1234567 → "1.2M". */
function formatPointCount(count: number): string {
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(1)}M`;
  }
  if (count >= 1_000) {
    return `${(count / 1_000).toFixed(1)}K`;
  }
  return String(count);
}

/** How auto-segment treats the detected dominant plane (table/ground). */
export type AutoSegPlaneAction = 'hide' | 'class' | 'keep';

/** Editor-level auto-segmentation request: algorithm params + label targets. */
export interface AutoSegmentRunParams extends Omit<AutoSegmentParams, 'seed'> {
  /** Class painted on every cluster; each cluster gets its own instance id. */
  clusterClassId: string;
  /** Plane handling: hide the points, label them as a class, or leave them. */
  planeAction: AutoSegPlaneAction;
  /** Target class when planeAction is 'class'. */
  planeClassId?: string | null;
  /** Hide points that ended up in no kept cluster. */
  hideNoise: boolean;
}

/** Outcome facts for the editor's result message. */
/** Outcome of painting the selected cuboid's points as an instance. */
export type CuboidPaintResult =
  | {status: 'ok'; painted: number; instanceId: number}
  | {status: 'no_cuboid' | 'no_class' | 'no_points'};

export interface AutoSegmentRunSummary {
  clusterCount: number;
  /** Points painted into clusters. */
  clusterPoints: number;
  planeCount: number;
  invalidCount: number;
  noiseCount: number;
  /** Points display-hidden by this run (invalid + plane/noise per options). */
  hiddenCount: number;
}

/** Per-point label statistics for the status bar. */
export interface PointCloudSegStats {
  total: number;
  labeled: number;
  byClass: Array<{classId: string; count: number}>;
  /** Distinct painted instances (id ≥ 1) with their dominant class. */
  instances: Array<{instanceId: number; classId: string; count: number}>;
}

const ORTHO_WIDTH_KEY = 'cvp.annotate.orthoWidth';
const ORTHO_WIDTH_DEFAULT = 224;
const ORTHO_WIDTH_MIN = 140;
const ORTHO_WIDTH_MAX = 560;

const ORTHO_ROWS_KEY = 'cvp.annotate.orthoRows';
const ORTHO_ROW_MIN = 0.12;

const PROJECTION_KEY = 'cvp.annotate.projection';

// ---- GPU index picking shaders ------------------------------------------------
// Each point renders its index+1 as RGBA8 (0 = background) into an offscreen
// target with depth testing, so reading pixels back yields exactly the points
// visible on screen. RGBA8 encodes ~16.7M indices — beyond the streaming
// point budget, so LOD picking (many node geometries sharing one index space
// via uIndexBase) fits too. USE_VISIBILITY is only defined for the full-load
// cloud: its hidden points (visibility attribute) are discarded, while LOD
// node geometries carry no such attribute.
const PICK_VERTEX_SHADER = /* glsl */ `
precision highp float;
in vec3 position;
#ifdef USE_VISIBILITY
in float visibility;
#endif
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform float uPointSize;
uniform int uIndexBase;
flat out vec4 vPickColor;
flat out float vVis;
void main() {
  int idx = gl_VertexID + uIndexBase + 1;
  vPickColor = vec4(
    float(idx & 255),
    float((idx >> 8) & 255),
    float((idx >> 16) & 255),
    float((idx >> 24) & 255)
  ) / 255.0;
#ifdef USE_VISIBILITY
  vVis = visibility;
#else
  vVis = 1.0;
#endif
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = vVis < 0.5 ? 0.0 : uPointSize;
}
`;

const PICK_FRAGMENT_SHADER = /* glsl */ `
precision highp float;
flat in vec4 vPickColor;
flat in float vVis;
out vec4 outColor;
void main() {
  if (vVis < 0.5) discard;
  outColor = vPickColor;
}
`;

// Stable default so an omitted highlight prop never retriggers the recolor
// effect (a fresh [] every render would).
const EMPTY_HIGHLIGHT_INSTANCES: number[] = [];

/** Minimal HSL → RGB (all channels 0..1) for instance tinting. */
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h * 12) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) =>
    l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

/** Decode one RGBA8 picking pixel back to a point index (-1 = background). */
function decodePickIndex(buf: Uint8Array, offset: number): number {
  return (
    buf[offset] +
    buf[offset + 1] * 256 +
    buf[offset + 2] * 65536 +
    buf[offset + 3] * 16777216 -
    1
  );
}

// ---- 3D vector geometry vertex editing (pure helpers) --------------------------

type Vec3Tuple = [number, number, number];

/** Geometries whose vertices can be edited in place. */
export type Vector3DGeometry =
  Point3DGeometry | Polyline3DGeometry | Polygon3DGeometry | Keypoints3DGeometry;

const VECTOR_3D_TYPES = new Set([
  'point_3d',
  'polyline_3d',
  'polygon_3d',
  'keypoints_3d',
]);

/** Tools whose click drops a world point through the shared snap resolver. */
const PLACING_3D_TOOLS = new Set<string>([
  'point-3d',
  'polyline-3d',
  'polygon-3d',
  'keypoint-3d',
  'comment',
]);

function vectorVertices(geometryType: string, geometry: unknown): Vec3Tuple[] | null {
  if (geometryType === 'point_3d') {
    const g = geometry as Point3DGeometry;
    return [[g.x, g.y, g.z]];
  }
  if (geometryType === 'polyline_3d') {
    return (geometry as Polyline3DGeometry).points.map(p => [...p] as Vec3Tuple);
  }
  if (geometryType === 'polygon_3d') {
    return (geometry as Polygon3DGeometry).exterior.map(p => [...p] as Vec3Tuple);
  }
  if (geometryType === 'keypoints_3d') {
    return (geometry as Keypoints3DGeometry).nodes.map(n => [n.x, n.y, n.z]);
  }
  return null;
}

function replaceVertex(
  geometryType: string,
  geometry: unknown,
  index: number,
  pos: Vec3Tuple
): Vector3DGeometry | null {
  if (geometryType === 'point_3d') {
    return {x: pos[0], y: pos[1], z: pos[2]};
  }
  if (geometryType === 'polyline_3d') {
    const g = geometry as Polyline3DGeometry;
    return {
      ...g,
      points: g.points.map((p, i) => (i === index ? pos : ([...p] as Vec3Tuple))),
    };
  }
  if (geometryType === 'polygon_3d') {
    const g = geometry as Polygon3DGeometry;
    return {
      ...g,
      exterior: g.exterior.map((p, i) => (i === index ? pos : ([...p] as Vec3Tuple))),
    };
  }
  if (geometryType === 'keypoints_3d') {
    const g = geometry as Keypoints3DGeometry;
    return {
      ...g,
      nodes: g.nodes.map((n, i) =>
        i === index ? {...n, x: pos[0], y: pos[1], z: pos[2]} : n
      ),
    };
  }
  return null;
}

/** Insert a vertex after `index` (polyline/polygon only). */
function insertVertexAfter(
  geometryType: string,
  geometry: unknown,
  index: number,
  pos: Vec3Tuple
): Vector3DGeometry | null {
  if (geometryType === 'polyline_3d') {
    const g = geometry as Polyline3DGeometry;
    const points = g.points.map(p => [...p] as Vec3Tuple);
    points.splice(index + 1, 0, pos);
    return {...g, points};
  }
  if (geometryType === 'polygon_3d') {
    const g = geometry as Polygon3DGeometry;
    const exterior = g.exterior.map(p => [...p] as Vec3Tuple);
    exterior.splice(index + 1, 0, pos);
    return {...g, exterior};
  }
  return null;
}

/** Step one joint through visible → occluded → absent (the 2D right-click). */
function cycleNodeVisibilityAt(
  geometry: Keypoints3DGeometry,
  index: number
): Keypoints3DGeometry | null {
  const node = geometry.nodes[index];
  if (!node) return null;
  return {
    ...geometry,
    nodes: geometry.nodes.map((n, i) =>
      i === index ? {...n, visibility: cycleVisibility(nodeVisibility(n))} : n
    ),
  };
}

/** Remove a vertex, honoring minimum counts (polyline 2, polygon 3, keypoints 1). */
function removeVertexAt(
  geometryType: string,
  geometry: unknown,
  index: number
): Vector3DGeometry | null {
  if (geometryType === 'polyline_3d') {
    const g = geometry as Polyline3DGeometry;
    if (g.points.length <= 2) return null;
    return {...g, points: g.points.filter((_, i) => i !== index)};
  }
  if (geometryType === 'polygon_3d') {
    const g = geometry as Polygon3DGeometry;
    if (g.exterior.length <= 3) return null;
    return {...g, exterior: g.exterior.filter((_, i) => i !== index)};
  }
  if (geometryType === 'keypoints_3d') {
    const g = geometry as Keypoints3DGeometry;
    if (g.nodes.length <= 1) return null;
    // Edges reference node indices — drop edges touching the removed node and
    // shift the higher indices down.
    const edges = (g.edges ?? [])
      .filter(([a, b]) => a !== index && b !== index)
      .map(
        ([a, b]) => [a > index ? a - 1 : a, b > index ? b - 1 : b] as [number, number]
      );
    return {
      ...g,
      nodes: g.nodes.filter((_, i) => i !== index),
      ...(g.edges ? {edges} : {}),
    };
  }
  return null;
}

/** Imperative API so the editor toolbar can drive the 3D camera. */
export interface ImportLabelsResult {
  status: 'ok' | 'no-cloud' | 'count-mismatch';
  applied: number;
  total: number;
  fileCount?: number;
}

/** Outcome of `applySegmentation`. */
export interface ApplySegmentationResult {
  status: 'ok' | 'no-cloud' | 'count-mismatch';
  /** Points painted by the entries. */
  applied: number;
  total: number;
}

export interface PointCloudCanvasHandle {
  /** Re-frame the perspective and ortho cameras onto the cloud (fit to screen). */
  fitToView: () => void;
  /**
   * Set the main view's zoom to an exact % of the fit framing (100 = fit),
   * clamped to the configured zoom limits. Keeps the view direction and orbit
   * target — only the distance (perspective) or frustum zoom (ortho) moves.
   */
  setZoomPct: (pct: number) => void;
  /** Zoom by a factor (> 1 zooms in), clamped to the same limits. */
  zoomBy: (factor: number) => void;
  /**
   * Collect the current per-point labels into one point_segmentation annotation
   * per labeled class (RLE-encoded). Empty classes are omitted.
   */
  exportSegmentation: () => SegmentationEntry[];
  /** 지금 점 객체를 세운 뒤 사용자가 분할을 바꿨는가(시퀀스의 저장이 지금 프레임을 내보낼지 정한다). */
  segmentationChanged: () => boolean;
  /**
   * Apply a per-point integer label array (e.g. from a .label/.labels/segment.npy
   * file) to the loaded cloud. With `mapping` (file value → class id, null =
   * skip) values resolve explicitly; without it, integer L maps to the L-th
   * point_segmentation class (0-based) and out-of-range values stay unlabeled.
   * Requires the label count to match the cloud's point count.
   */
  importPointLabels: (
    labels: Int32Array,
    mapping?: Array<[number, string | null]>
  ) => ImportLabelsResult;
  /**
   * Paint ready-made point_segmentation entries (RLE + class + optional
   * instanceId) onto the loaded cloud as one undoable gesture. `replace` clears
   * every existing label first; `add` only overwrites the points the entries
   * cover, so what a person painted elsewhere survives. The caller owns the
   * instance numbering — ids must already be unique within the scene.
   */
  applySegmentation: (
    entries: SegmentationEntry[],
    mode: 'add' | 'replace'
  ) => ApplySegmentationResult;
  /** Revert the last paint/erase/import gesture. False when nothing to undo. */
  undoSegmentation: () => boolean;
  /** Re-apply the last undone gesture. False when nothing to redo. */
  redoSegmentation: () => boolean;
  /**
   * Shrink/grow the selected cuboid to the yaw-aligned tight bounds of the
   * points inside it (slightly expanded). False when nothing applied.
   */
  fitSelectedCuboidToPoints: () => boolean;
  /** Drop the selected cuboid's bottom face onto the ground. */
  snapSelectedCuboidToGround: () => boolean;
  /**
   * Paint every visible point inside the selected cuboid as one segmentation
   * instance of a point_segmentation class (undoable). Re-painting the same
   * cuboid reuses its instance and releases the points it painted before, so
   * moving the box and painting again keeps the instance in sync.
   */
  paintSelectedCuboidPoints: () => CuboidPaintResult;
  /** Jump the main camera to an axis-aligned preset (numpad-style views). */
  setCameraPreset: (view: 'top' | 'front' | 'side', opposite?: boolean) => void;
  /**
   * Store `dimensions` as the remembered ghost-box size for `classId`, so the
   * next cuboid placed for that class starts at this size. False if the class
   * id or dimensions are invalid.
   */
  setDefaultCuboidSize: (
    classId: string,
    dimensions: [number, number, number]
  ) => boolean;
  /** Per-point classification codes carried by the loaded file (LAS), if any. */
  getCloudClassification: () => Int32Array | null;
  /** Clear every point of one instance (undoable). False when nothing changed. */
  clearInstance: (instanceId: number) => boolean;
  /**
   * Rewrite every point of `sourceIds` to instance `targetId` as one undoable
   * gesture. Class labels stay untouched — merging joins over-segmented
   * pieces, whatever class each point carries. False when nothing changed.
   */
  mergeInstances: (targetId: number, sourceIds: number[]) => boolean;
  /**
   * Run the auto-segmentation pipeline (worker) and paint the result: clusters
   * become instances of the target class, the dominant plane is hidden/labeled
   * per the options, and invalid/noise points can be display-hidden. Label and
   * instance changes are one undoable gesture; hiding is display-only. Null
   * when no cloud is loaded or a run is already in flight.
   */
  runAutoSegment: (
    params: AutoSegmentRunParams
  ) => Promise<AutoSegmentRunSummary | null>;
  /** Unhide points hidden by auto-segment runs. False when none were hidden. */
  clearAutoHidden: () => boolean;
  /**
   * Cancel the in-progress placement, if any: a half-made dimension or guide
   * session first, else a half-built 3D polyline/polygon/keypoint shape.
   * False when there was none — the editor's Esc handler uses that to fall
   * through to the next layer (clear selection, then reset the tool), as the
   * 2D canvas does.
   */
  cancelPendingShape: () => boolean;
  /**
   * Capture the current 3D view as a PNG blob for use as the sample thumbnail.
   * Renders once (so the frame is fresh) and downscales the longer edge to
   * `maxSize` (default 1024). Null when the renderer isn't ready.
   */
  captureSnapshot: (maxSize?: number) => Promise<Blob | null>;
}

/** 시퀀스의 한 프레임. 편집기가 프레임 캐시에서 꺼내 준다. */
export interface SequenceFrameInput {
  /** 시퀀스를 가리는 값(샘플 id). 바뀌면 첫 프레임처럼 카메라를 맞춘다. */
  key: string;
  index: number;
  cloud: ParsedPointCloud;
}

interface PointCloudCanvasProps {
  data?: ArrayBuffer;
  /**
   * 시퀀스의 지금 프레임. 주면 `data` · `octreeSource` 경로는 돌지 않는다. 바뀌면 새 점 객체를 세운 뒤 같은 틱에
   * 옛 것과 바꾼다(빈 화면 · 불러오는 중 덮개 없음). 카메라 · 그리드 · 선택은 그대로 두고, 시퀀스의 첫 프레임에서만
   * 카메라를 맞춘다.
   */
  sequenceFrame?: SequenceFrameInput | null;
  /**
   * 시퀀스에서 고른 트랙의 경로: 키프레임의 중심을 프레임 순으로 잇는 점선과 키프레임마다 점. 없으면 그리지 않는다.
   */
  trackPath?: {points: Array<[number, number, number]>; color: string} | null;
  /**
   * Streaming-LOD source: the sample's CVPO octree derivative, served with
   * Range support. When set (and `data` is not), the canvas renders
   * view-dependent octree nodes fetched on demand instead of a full-load
   * cloud — navigation-only; editing tools need the full-load path.
   */
  octreeSource?: {url: string; headers?: Record<string, string>} | null;
  downloadProgress?: SampleDownloadProgress | null;
  fileName?: string;
  annotations?: EditorAnnotation[];
  classes?: ClassDef[];
  selectedIds?: string[];
  activeTool?: EditorTool;
  activeClassId?: string | null;
  backgroundColor?: string;
  pointSize?: number;
  defaultCuboidHeight?: number;
  transformMode?: 'translate' | 'rotate' | 'scale';
  /**
   * Restrict the rotate gizmo to the yaw (up-axis) ring. Holding Alt still
   * unlocks all three rings while pressed; false shows every ring permanently.
   */
  rotationAxisLock?: boolean;
  /** Which axis is "up": decides the cuboid ground plane and height axis. */
  upAxis?: 'y' | 'z';
  /** Show the ground reference grid (auto-sized/oriented to the cloud + up axis). */
  showGrid?: boolean;
  /** Opacity of the ground grid lines (0–1). Higher = more visible. */
  gridOpacity?: number;
  /**
   * Up-axis height the ground grid sits at (world units). null = auto: the
   * cloud's bottom face. The grid plane IS the ground — ground snapping and
   * cuboid grounding land exactly on it.
   */
  gridHeight?: number | null;
  showOrthoViews?: boolean;
  /**
   * Free (trackball-style) orbit: vertical drags keep spinning past straight
   * up/down instead of clamping at the poles. Off restores the classic
   * up-locked orbit that stops at the vertical extremes.
   */
  continuousRotation?: boolean;
  /**
   * What a rotation drag pivots on: the world origin, the cloud's bounding
   * center, or the cloud point under the view center / the cursor (either
   * falling back to the orbit target when nothing is there).
   */
  orbitPivotMode?: OrbitPivotMode;
  /** Main-view zoom range in % of the fit framing (min = out, max = in). */
  zoomLimits?: ZoomLimitsPct;
  /**
   * Reports the main view's zoom in % of the fit framing (100 = fit) whenever
   * the rounded value changes — drives the editor's status-bar readout. Fires
   * on rendered frames only, so an idle camera costs nothing.
   */
  onZoomChange?: (pct: number) => void;
  /** Point coloring: raw RGB, class labels, or height/intensity colormaps. */
  colorView?: PointCloudColorView;
  /** Decoded texture image for the 'texture' view, sampled via the PLY UVs. */
  textureBitmap?: ImageBitmap | null;
  /**
   * Projective texture registration: when the cloud carries no native UVs,
   * this camera solve (pixel↔point pairs + image size) generates per-point
   * UVs for the texture view. Null leaves the cloud's own UVs (if any).
   */
  textureRegistration?: TextureRegistration | null;
  /**
   * When true, a click reports the world coordinate of the point under the
   * cursor via onPickWorldPoint instead of the usual tool action — used to
   * collect 3D correspondences during texture registration.
   */
  pickWorldMode?: boolean;
  /** Fires with the picked [x,y,z] while pickWorldMode is active. */
  onPickWorldPoint?: (point: [number, number, number]) => void;
  /**
   * World-space markers drawn on top of the cloud (occlusion-ignoring) — used
   * to show the picked correspondence points during texture registration.
   */
  worldMarkers?: WorldMarker[];
  /** Fired when a cloud finishes building (point count, available fields). */
  onCloudLoaded?: (info: PointCloudInfo) => void;
  /** 시퀀스의 프레임을 세울 때마다 부른다. `onCloudLoaded` 는 시퀀스의 첫 프레임에서만 부른다. */
  onFrameMounted?: (index: number, info: PointCloudInfo) => void;
  /**
   * 시퀀스에서 다른 프레임을 세우기 직전, 떠나는 프레임에서 분할을 바꿨으면 그 분할을 준다(`exportSegmentation`
   * 과 같은 꼴). 바꾸지 않았으면 부르지 않는다.
   */
  onFrameLeave?: (index: number, segmentation: SegmentationEntry[]) => void;
  /**
   * Points the streaming-LOD path draws right now (its selected, loaded
   * nodes); null whenever the cloud is not on that path.
   */
  onLodShownPointsChange?: (count: number | null) => void;
  /** Label-based point visibility rule (hide labeled / show only labeled). */
  segVisibilityMode?: SegVisibilityMode;
  /** point_segmentation class ids whose points are individually hidden. */
  hiddenSegClassIds?: string[];
  /**
   * Segmentation selection scope: 'surface' labels only the points visible on
   * screen (GPU-picked, occlusion-aware); 'through' labels every point whose
   * projection falls inside the region (legacy frustum behavior).
   */
  segSelectionScope?: 'surface' | 'through';
  /**
   * Elevation slice as normalized [low, high] over the cloud's up-axis range
   * (display + selection filter; [0, 1] shows everything).
   */
  sliceRange?: [number, number];
  /**
   * CAD-style dimensions pinned to the cloud. Drawn entirely as scene objects
   * (no HTML overlay) so they also appear in the docked ortho views and in
   * `captureSnapshot()`.
   */
  dimensions?: RenderableDimension[];
  /** Rendering parameters exposed through the display settings menu. */
  dimensionStyle?: DimensionRenderStyle;
  /** Highlighted dimension (selected in the panel or on the canvas). */
  selectedDimensionId?: string | null;
  /** Dimension under the cursor. */
  hoveredDimensionId?: string | null;
  /** Which dimension kind the tool places next. */
  dimensionKind?: DimensionKind;
  /**
   * How many points the in-progress dimension has taken so far (0 while idle).
   * The placement session lives in a ref here, so the hint card can only state
   * the current step if the canvas reports every change.
   */
  onDimensionPlacementChange?: (placed: number) => void;
  /** A dimension was completed on the canvas. */
  onAddDimension?: (kind: DimensionKind, geometry: DimensionGeometry) => void;
  /** An existing dimension was reshaped (offset, endpoint or text drag). */
  onUpdateDimension?: (id: string, geometry: DimensionGeometry) => void;
  /** Canvas click selected (or cleared) a dimension. */
  onSelectDimension?: (id: string | null) => void;
  /** Cursor entered or left a dimension. */
  onHoverDimension?: (id: string | null) => void;
  /** Delete key pressed with a dimension selected. */
  onDeleteDimension?: (id: string) => void;
  /** Which object-snap sources the dimension tool honours. */
  snapSettings?: SnapSettings;
  /** Snap marker appearance: radius scale + optional single-colour override. */
  snapMarkerStyle?: SnapMarkerStyle;
  /**
   * The snap the marker currently sits on, or null once it goes away. Every
   * placement tool resolves its point in here, so the status bar can only read
   * out the coordinate a click would take if the canvas reports it.
   */
  onSnapChange?: (snap: SnapCandidate | null) => void;
  /** Draw W/H/D on the selected cuboid (derived, never stored). */
  showCuboidAutoDimensions?: boolean;
  /**
   * Guide lines pinned to the cloud — dashed reference lines that dimension
   * endpoints snap to. Scene objects like dimensions, so they also appear in the
   * docked ortho views and in `captureSnapshot()`.
   */
  guides?: RenderableGuide[];
  /** Guide rendering parameters (line width). */
  guideStyle?: GuideRenderStyle;
  /** Highlighted guide (selected in the panel or on the canvas). */
  selectedGuideId?: string | null;
  /** Guide under the cursor. */
  hoveredGuideId?: string | null;
  /** Which guide kind/axis the tool places next (cycled with the U key). */
  guideKind?: GuideKind;
  guideAxis?: GuideAxis;
  /** A guide was completed on the canvas. */
  onAddGuide?: (kind: GuideKind, geometry: GuideGeometry) => void;
  /** Canvas click selected (or cleared) a guide. */
  onSelectGuide?: (id: string | null) => void;
  /** Cursor entered or left a guide. */
  onHoverGuide?: (id: string | null) => void;
  /** Delete key pressed with a guide selected. */
  onDeleteGuide?: (id: string) => void;
  /** Label statistics, refreshed after every visibility/label change. */
  onSegStats?: (stats: PointCloudSegStats) => void;
  /** Instance id painted alongside the class (0 = semantic-only painting). */
  activeSegInstance?: number;
  /**
   * Instances whose selection is highlighted in every view (empty = none):
   * their points blend toward white while the rest of the cloud dims, so the
   * picked objects are unmistakable regardless of the color view.
   */
  highlightSegInstances?: number[];
  /**
   * Display settings shared with the 2D canvas. `colorMode` colors shapes (and
   * tints labeled points) per instance instead of per class; `objectOpacity`
   * drives shape fills, which `fillMode: 'outline'` drops entirely.
   */
  objectOpacity?: number;
  showLabels?: boolean;
  /** Object tag orientation: camera-facing billboard or flat above the object. */
  labelTextMode?: LabelTextMode;
  fillMode?: FillMode;
  colorMode?: ColorMode;
  /** Persisted point_segmentation annotations to paint onto the cloud on load. */
  segmentation?: SegmentationEntry[];
  /** Fired after a paint/erase gesture changes the labels (to flag unsaved). */
  onSegmentationChange?: () => void;
  onSelect?: (id: string | null, mode: SelectMode) => void;
  /**
   * Right-click on the cloud: reports the object under the cursor (selecting it
   * first, as the 2D canvas does) plus the world point to paste at. Not fired
   * when the click lands on a vertex handle — that gesture deletes the vertex.
   */
  onContextMenu?: (state: CanvasContextMenuState) => void;
  onAddCuboid?: (geometry: CuboidGeometry, classId: string) => void;
  onUpdateCuboid?: (id: string, geometry: CuboidGeometry) => void;
  /** Vertex-level edits of the selected point/polyline/polygon/keypoints 3D. */
  onUpdateVector3D?: (id: string, geometry: Vector3DGeometry) => void;
  // Overlay slots anchored to the MAIN 3D view (right of the ortho panel), so
  // editor chrome never covers the docked Top/Front/Side split views.
  topLeftOverlay?: ReactNode;
  topCenterOverlay?: ReactNode;
  /** Stacked below the viewport gizmo in the top-right corner. */
  topRightOverlay?: ReactNode;
  /** Positioning context spans the main view; children place themselves. */
  bottomLeftOverlay?: ReactNode;
  // 3D vector annotations created by clicking points in the cloud. Polyline /
  // polygon / keypoint shapes are finished with a double-click.
  onAddPoint3D?: (geometry: Point3DGeometry, classId: string) => void;
  onAddPolyline3D?: (geometry: Polyline3DGeometry, classId: string) => void;
  onAddPolygon3D?: (geometry: Polygon3DGeometry, classId: string) => void;
  onAddKeypoints3D?: (geometry: Keypoints3DGeometry, classId: string) => void;
  /**
   * Review issues pinned to world points, drawn as HTML markers that track the
   * camera. The comment tool anchors a new pin on the picked cloud point and
   * reports it through onPlaceComment; the rest mirrors the 2D editor's wiring.
   */
  issues?: Issue[];
  selectedIssueId?: string | null;
  commentDraft?: CommentDraft3D | null;
  isSubmittingComment?: boolean;
  onPlaceComment?: (x: number, y: number, z: number) => void;
  onSelectIssue?: (id: string) => void;
  onSubmitCommentDraft?: (body: string) => void;
  onCancelCommentDraft?: () => void;
  className?: string;
}

type OrthoAxis = 'top' | 'front' | 'side';

interface OrbitLike {
  target: import('three').Vector3;
  minDistance: number;
  maxDistance: number;
  minZoom: number;
  maxZoom: number;
  update: () => void;
  dispose: () => void;
  enabled: boolean;
}

/** The main viewport camera: either projection, swapped by the gizmo toggle. */
type MainCamera =
  import('three').PerspectiveCamera | import('three').OrthographicCamera;

function isOrthoCamera(cam: MainCamera): cam is import('three').OrthographicCamera {
  return (cam as import('three').OrthographicCamera).isOrthographicCamera === true;
}

/**
 * World size for a dropped keypoint skeleton: ~30% of the shorter viewport side
 * at the placement depth. Scene units are arbitrary (a room and a city both look
 * "normal" once framed), so sizing off the view — as the 2D editor sizes off the
 * image — is what keeps a fresh skeleton grabbable at any zoom.
 */
function skeletonWorldSize(cam: MainCamera, distance: number, rect: DOMRect): number {
  const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1;
  let viewHeight: number;
  if (isOrthoCamera(cam)) {
    viewHeight = (cam.top - cam.bottom) / (cam.zoom || 1);
  } else {
    viewHeight = 2 * Math.max(distance, 1e-3) * Math.tan((cam.fov * Math.PI) / 360);
  }
  return Math.max(viewHeight * Math.min(1, aspect) * 0.3, 1e-3);
}

// The ortho main camera sits this many cloud radii from the target: far enough
// that the whole cloud stays inside the frustum from any angle, and (unlike
// perspective) with no effect on scale — `zoom` alone drives that.
const MAIN_ORTHO_DIST = (radius: number) => radius * 4 + 1;

/**
 * World height the viewport covers `dist` in front of the camera. Perspective
 * widens with distance; ortho's frustum is fixed and only `zoom` scales it.
 */
function viewHeightAt(cam: MainCamera, dist: number): number {
  if (isOrthoCamera(cam)) return (cam.top - cam.bottom) / cam.zoom;
  return 2 * dist * Math.tan((cam.fov * Math.PI) / 360);
}

/** Main-view perspective FOV (deg); the fit distance derives from it. */
const PERSPECTIVE_FOV = 60;

/**
 * Half-size (CSS px) of the picking window searched under the cursor for the
 * orbit pivot. Wider than the vector tools' snap so a click beside a sparse
 * cloud still lands on a point.
 */
const ORBIT_PIVOT_PICK_RADIUS = 12;

/** The 100% orbit distance for the main perspective camera (NOT the radius). */
function mainFitDistance(radius: number): number {
  return perspectiveFitDistance(radius, PERSPECTIVE_FOV);
}

/**
 * The main view's zoom as a % of the fit framing. Reading it off the view
 * height (rather than the orbit distance) makes both projections report the
 * same number — the ortho/perspective toggle preserves the view height, so the
 * readout survives the swap.
 */
function mainZoomPct(cam: MainCamera, dist: number, radius: number): number {
  return zoomPctFromViewHeight(radius, viewHeightAt(cam, dist));
}

/**
 * Move the main camera to an exact zoom % of the fit framing, clamped to the
 * orbit limits. Only the distance (perspective) or the frustum zoom (ortho)
 * changes — the view direction and orbit target stay put.
 */
function applyZoomPct(ctx: SceneContext, radius: number, pct: number) {
  const {camera, controls} = ctx;
  const wanted = Number.isFinite(pct) && pct > 0 ? pct : 100;
  if (isOrthoCamera(camera)) {
    camera.zoom = Math.max(controls.minZoom, Math.min(controls.maxZoom, wanted / 100));
    camera.updateProjectionMatrix();
  } else {
    const dist = Math.max(
      controls.minDistance,
      Math.min(controls.maxDistance, (mainFitDistance(radius) * 100) / wanted)
    );
    // Rewrite the position in place as target + direction × dist.
    camera.position.sub(controls.target);
    // A camera sitting exactly on its target has no direction to keep.
    if (camera.position.lengthSq() < 1e-12) camera.position.set(0, 0, 1);
    camera.position.setLength(dist).add(controls.target);
  }
  ctx.requestRedraw();
}

/** Distance from the target that frames a cloud of `radius` (see viewHeightAt). */
function frameDistance(cam: MainCamera, radius: number): number {
  if (isOrthoCamera(cam)) return MAIN_ORTHO_DIST(radius);
  return radius / Math.tan((cam.fov * Math.PI) / 360);
}

/** Near/far planes scaled to the cloud so depth precision stays usable. */
function applyClipping(cam: MainCamera, radius: number) {
  if (isOrthoCamera(cam)) {
    cam.near = 0.001;
    cam.far = radius * 200 + 10;
  } else {
    cam.near = radius * 0.001;
    cam.far = radius * 100;
  }
}

/**
 * Size the ortho frustum so a half-height of `radius` fills the viewport — the
 * same framing `frameDistance` gives the perspective camera. Leaves `zoom`
 * alone so a resize doesn't undo the user's zoom.
 */
function applyOrthoFrustum(
  cam: import('three').OrthographicCamera,
  radius: number,
  aspect: number
) {
  cam.left = -radius * aspect;
  cam.right = radius * aspect;
  cam.top = radius;
  cam.bottom = -radius;
}

interface OrthoView {
  axis: OrthoAxis;
  renderer: import('three').WebGLRenderer;
  camera: import('three').OrthographicCamera;
  container: HTMLDivElement;
  controls?: OrbitLike;
}

interface SceneContext {
  renderer: import('three').WebGLRenderer;
  scene: import('three').Scene;
  /** The camera the main view currently renders through (see MainCamera). */
  camera: MainCamera;
  controls: OrbitLike;
  cuboidGroup: import('three').Group;
  orthoViews: OrthoView[];
  animationId: number;
  requestRedraw: () => void;
}

/**
 * Frame the main camera + its orbit target onto the cloud's bounding sphere.
 * Shared by the initial load and the "fit to screen" action. Y-up frames from
 * +Z (a "front" view); Z-up frames from -Y so the horizon stays horizontal for
 * LiDAR-style clouds. `aspect` is the viewport's width/height — the ortho
 * camera has no `aspect` of its own, its frustum carries it.
 */
function fitMainCamera(
  camera: MainCamera,
  controls: OrbitLike,
  center: {x: number; y: number; z: number},
  radius: number,
  upAxis: 'y' | 'z',
  aspect: number,
  zoom: ZoomDistanceLimits
) {
  if (isOrthoCamera(camera)) {
    applyOrthoFrustum(camera, radius, aspect);
    camera.zoom = 1;
  } else {
    camera.aspect = aspect;
  }
  const dist = frameDistance(camera, radius);
  if (upAxis === 'z') {
    camera.position.set(center.x, center.y - dist, center.z);
  } else {
    camera.position.set(center.x, center.y, center.z + dist);
  }
  // Free (continuous) rotation may have rolled the up vector; re-framing is
  // the canonical view, so level the horizon again.
  camera.up.set(0, upAxis === 'z' ? 0 : 1, upAxis === 'z' ? 1 : 0);
  applyClipping(camera, radius);
  camera.updateProjectionMatrix();
  controls.target.set(center.x, center.y, center.z);
  controls.minDistance = zoom.minDistance;
  controls.maxDistance = zoom.maxDistance;
  controls.minZoom = zoom.minZoom;
  controls.maxZoom = zoom.maxZoom;
  camera.lookAt(center.x, center.y, center.z);
  controls.update();
}

/**
 * Frame an orthographic camera onto the cloud's bounding sphere so it shows a
 * Top / Front / Side projection for the scene's up axis. Y-up: Top looks down
 * -Y, Front down -Z, Side down -X. Z-up (LiDAR): Top looks down -Z, Front
 * along +Y, Side down -X. Resets any user pan/zoom so it doubles as the
 * per-view "fit" routine.
 */
function fitOrthoCamera(
  view: OrthoView,
  center: {x: number; y: number; z: number},
  radius: number,
  upAxis: 'y' | 'z'
) {
  const w = view.container.clientWidth || 1;
  const h = view.container.clientHeight || 1;
  const aspect = w / h;
  const r = radius * 1.15;
  const cam = view.camera;
  cam.left = -r * aspect;
  cam.right = r * aspect;
  cam.top = r;
  cam.bottom = -r;
  cam.near = 0.001;
  cam.far = radius * 200 + 10;
  cam.zoom = 1;
  const dist = radius * 4 + 1;
  if (upAxis === 'z') {
    if (view.axis === 'top') {
      cam.position.set(center.x, center.y, center.z + dist);
      cam.up.set(0, 1, 0);
    } else if (view.axis === 'front') {
      cam.position.set(center.x, center.y - dist, center.z);
      cam.up.set(0, 0, 1);
    } else {
      cam.position.set(center.x + dist, center.y, center.z);
      cam.up.set(0, 0, 1);
    }
  } else if (view.axis === 'top') {
    cam.position.set(center.x, center.y + dist, center.z);
    cam.up.set(0, 0, -1);
  } else if (view.axis === 'front') {
    cam.position.set(center.x, center.y, center.z + dist);
    cam.up.set(0, 1, 0);
  } else {
    cam.position.set(center.x + dist, center.y, center.z);
    cam.up.set(0, 1, 0);
  }
  cam.lookAt(center.x, center.y, center.z);
  cam.updateProjectionMatrix();
  view.renderer.setSize(w, h);
  if (view.controls) {
    view.controls.target.set(center.x, center.y, center.z);
    view.controls.update();
  }
}

/** The main viewport's width/height, for the camera projection. */
function mainAspect(ctx: SceneContext): number {
  const dom = ctx.renderer.domElement;
  return (dom.clientWidth || 1) / (dom.clientHeight || 1);
}

function getExtension(fileName: string): string {
  const parts = fileName.split('.');
  return parts[parts.length - 1]?.toLowerCase() ?? '';
}

/**
 * Triangle indices for a 3D polygon ring, earcut over the ring's best-fit plane
 * so concave outlines still fill correctly. Empty when the ring is degenerate
 * (fewer than 3 points, or all points collinear).
 */
function triangulateRing3D(
  THREE: typeof import('three'),
  ring: Array<[number, number, number]>
): number[] {
  if (ring.length < 3) return [];
  // Newell's method: an area-weighted normal, stable for rings that are only
  // roughly planar (3D polygons are drawn by clicking, so they rarely are).
  const normal = new THREE.Vector3();
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    normal.x += (a[1] - b[1]) * (a[2] + b[2]);
    normal.y += (a[2] - b[2]) * (a[0] + b[0]);
    normal.z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  if (normal.lengthSq() === 0) return [];
  normal.normalize();
  // Any axis that isn't near-parallel to the normal seeds the in-plane basis.
  const seed =
    Math.abs(normal.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const u = new THREE.Vector3().crossVectors(seed, normal).normalize();
  const v = new THREE.Vector3().crossVectors(normal, u);
  const flat = ring.map(
    ([x, y, z]) =>
      new THREE.Vector2(
        new THREE.Vector3(x, y, z).dot(u),
        new THREE.Vector3(x, y, z).dot(v)
      )
  );
  return THREE.ShapeUtils.triangulateShape(flat, []).flat();
}

/**
 * World-space anchor for an annotation's text label, or null when the geometry
 * has no sensible anchor. Cuboids float their tag off the top face along the
 * scene's up axis; the rest anchor at their first defining point.
 *
 * A 3D point is the one geometry whose defining point is also the only thing
 * drawn there, so its tag would land right on the vertex marker and hide it (a
 * sprite is centred on its position, so half the tag sits below the point).
 * `lift` raises that tag along the up axis instead — pass the tag height to
 * clear the marker by half a tag.
 */
function annotationAnchor3D(
  ann: EditorAnnotation,
  upAxis: 'y' | 'z',
  lift = 0
): [number, number, number] | null {
  const lifted = (x: number, y: number, z: number): [number, number, number] =>
    upAxis === 'z' ? [x, y, z + lift] : [x, y + lift, z];
  switch (ann.geometryType) {
    case 'cuboid': {
      const g = ann.geometry as CuboidGeometry;
      const [x, y, z] = g.position;
      const [, h, d] = g.dimensions;
      return upAxis === 'z' ? [x, y, z + d / 2] : [x, y + h / 2, z];
    }
    case 'point_3d': {
      const g = ann.geometry as Point3DGeometry;
      return lifted(g.x, g.y, g.z);
    }
    case 'polyline_3d': {
      const g = ann.geometry as Polyline3DGeometry;
      return g.points[0] ?? null;
    }
    case 'polygon_3d': {
      const g = ann.geometry as Polygon3DGeometry;
      return g.exterior[0] ?? null;
    }
    case 'keypoints_3d': {
      const g = ann.geometry as Keypoints3DGeometry;
      const n = g.nodes[0];
      return n ? [n.x, n.y, n.z] : null;
    }
    default:
      return null;
  }
}

/**
 * A text tag rasterised to a canvas texture, ready to back either a
 * camera-facing sprite or a flat-lying plane. `aspect` is width / height.
 */
function makeLabelTexture(
  THREE: typeof import('three'),
  text: string,
  color: string
): {texture: import('three').CanvasTexture; aspect: number} | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const fontPx = 32;
  const pad = 8;
  const font = `600 ${fontPx}px system-ui, sans-serif`;
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + pad * 2;
  const h = fontPx + pad * 2;
  canvas.width = w;
  canvas.height = h;
  // Resizing the canvas resets the 2D context, so the font must be restated.
  ctx.font = font;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, pad, h / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return {texture, aspect: w / h};
}

/** localStorage key holding the remembered ghost-box size for a cuboid class. */
function cuboidSizeKey(classId: string): string {
  return `cvp.annotate.cuboidSize.${classId}`;
}

/** Remove and dispose every child (geometry + material) of a three.js group. */
function clearGroup(group: import('three').Group): void {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    const obj = child as unknown as {
      geometry?: {dispose(): void};
      material?: {dispose(): void};
    };
    obj.geometry?.dispose?.();
    obj.material?.dispose?.();
  }
}

/**
 * Annotation-aware point cloud canvas. Renders PCD/PLY via vanilla three.js,
 * owns an OrbitControls-driven camera, and exposes a cuboid group that later
 * tiers will populate with wireframe boxes and TransformControls gizmos.
 */
function PointCloudCanvasInner(
  {
    data,
    sequenceFrame = null,
    octreeSource = null,
    downloadProgress,
    fileName,
    annotations = [],
    classes = [],
    selectedIds = [],
    activeTool = 'select',
    activeClassId = null,
    backgroundColor = '#0b1220',
    pointSize = 2,
    defaultCuboidHeight = 1.5,
    transformMode = 'translate',
    rotationAxisLock = true,
    upAxis = 'y',
    showGrid = false,
    gridOpacity = 0.35,
    gridHeight = null,
    showOrthoViews = true,
    continuousRotation = DEFAULT_CONTINUOUS_ROTATION,
    orbitPivotMode = DEFAULT_ORBIT_PIVOT_MODE,
    zoomLimits,
    onZoomChange,
    colorView = 'rgb',
    textureBitmap = null,
    textureRegistration = null,
    pickWorldMode = false,
    onPickWorldPoint,
    worldMarkers = [],
    onCloudLoaded,
    onFrameMounted,
    onFrameLeave,
    trackPath = null,
    onLodShownPointsChange,
    segVisibilityMode = 'all',
    hiddenSegClassIds,
    segSelectionScope = 'surface',
    sliceRange,
    dimensions,
    dimensionStyle,
    selectedDimensionId = null,
    hoveredDimensionId = null,
    dimensionKind = 'aligned',
    onDimensionPlacementChange,
    onAddDimension,
    onUpdateDimension,
    onSelectDimension,
    onHoverDimension,
    onDeleteDimension,
    snapSettings,
    snapMarkerStyle,
    onSnapChange,
    showCuboidAutoDimensions = false,
    guides,
    guideStyle,
    selectedGuideId = null,
    hoveredGuideId = null,
    guideKind = 'axis',
    guideAxis = 'x',
    onAddGuide,
    onSelectGuide,
    onHoverGuide,
    onDeleteGuide,
    onSegStats,
    activeSegInstance = 0,
    highlightSegInstances = EMPTY_HIGHLIGHT_INSTANCES,
    objectOpacity = DISPLAY_DEFAULTS.objectOpacity,
    showLabels = DISPLAY_DEFAULTS.showLabels,
    labelTextMode = DISPLAY_DEFAULTS.labelTextMode,
    fillMode = DISPLAY_DEFAULTS.fillMode,
    colorMode = DISPLAY_DEFAULTS.colorMode,
    segmentation,
    onSegmentationChange,
    onSelect,
    onContextMenu,
    onAddCuboid,
    onUpdateCuboid,
    onUpdateVector3D,
    topLeftOverlay,
    topCenterOverlay,
    topRightOverlay,
    bottomLeftOverlay,
    onAddPoint3D,
    onAddPolyline3D,
    onAddPolygon3D,
    onAddKeypoints3D,
    issues,
    selectedIssueId = null,
    commentDraft = null,
    isSubmittingComment = false,
    onPlaceComment,
    onSelectIssue,
    onSubmitCommentDraft,
    onCancelCommentDraft,
    className,
  }: PointCloudCanvasProps,
  ref: ForwardedRef<PointCloudCanvasHandle>
) {
  const {errorText} = useHostFunctions();
  const {t} = useEditorI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const topViewRef = useRef<HTMLDivElement>(null);
  const frontViewRef = useRef<HTMLDivElement>(null);
  const sideViewRef = useRef<HTMLDivElement>(null);
  // 2D overlays on the ortho views for BEV cuboid handles / previews.
  const orthoOverlayTopRef = useRef<HTMLCanvasElement>(null);
  const orthoOverlayFrontRef = useRef<HTMLCanvasElement>(null);
  const orthoOverlaySideRef = useRef<HTMLCanvasElement>(null);
  // Dedicated top overlays for the in-progress segmentation lasso/rect outline
  // in each ortho view (kept separate from the cuboid-handle overlay so the two
  // never clobber each other's draws). Keyed by axis via ref callbacks.
  const orthoSegOverlaysRef = useRef<Partial<Record<OrthoAxis, HTMLCanvasElement>>>({});
  // Per-ortho-view TransformControls, exposed so the cuboid overlay's
  // capture-phase pointerdown can yield the gesture while the pointer hovers
  // a gizmo axis — stealing it would make the gizmo unclickable there.
  const orthoGizmosRef = useRef<Partial<Record<OrthoAxis, {axis: string | null}>>>({});
  // A finished ortho gizmo drag emits a trailing click; the overlay's
  // click-select swallows one click while this is set.
  const orthoGizmoClickGuardRef = useRef(false);
  const orthoPanelRef = useRef<HTMLDivElement>(null);
  const ctxRef = useRef<SceneContext | null>(null);
  const pointsRef = useRef<import('three').Points | null>(null);
  // Streaming-LOD runtime (CVPO octree) when octreeSource drives the render.
  const lodRuntimeRef = useRef<
    import('@/lib/point-cloud-lod-runtime').CvpoLodRuntime | null
  >(null);
  const [lodStats, setLodStats] = useState<
    import('@/lib/point-cloud-lod-runtime').CvpoLodStats | null
  >(null);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const orthoResizeObserverRef = useRef<ResizeObserver | null>(null);
  // The dynamically-imported three module, captured on scene init so the
  // navigation gizmo's camera helpers (below) can allocate Vector3/Quaternion.
  const threeRef = useRef<typeof import('three') | null>(null);
  // Camera-change listeners for the camera-tracking overlays (axis gizmo, issue
  // pins). Notified after every rendered frame, so they re-project only when the
  // camera actually moves.
  const frameListenersRef = useRef<Set<() => void>>(new Set());
  // Camera-scaled markers (the snap anchor, 3D vertex dots and their edit
  // handles): resized for whichever camera/viewport is about to draw — the snap
  // anchor to a constant pixel size, world-sized markers to one clamped between
  // a floor and a ceiling. Implementation lives next to the marker code below.
  const rescaleScreenMarkersRef = useRef<
    (camera: import('three').Camera, viewportHeightPx: number) => void
  >(() => {});
  // Groups holding those markers. Registered once when each group is created;
  // the rescale pass walks them and skips children that carry no marker size
  // (lines, faces, cuboid sub-groups).
  const scaledMarkerGroupsRef = useRef<Set<import('three').Group>>(new Set());
  // In-flight axis-snap animation (rAF id) so a new snap cancels the old one.
  const gizmoAnimRef = useRef<number | null>(null);
  // controls.enabled captured before an axis-snap tween takes over, restored
  // when it finishes (only sampled when no tween is already running).
  const gizmoPrevEnabledRef = useRef(true);
  const cloudCenterRef = useRef<{x: number; y: number; z: number}>({x: 0, y: 0, z: 0});
  const cloudRadiusRef = useRef(1);
  // Axis-aligned bounds of the loaded cloud; used to sit the ground grid on the
  // floor (min of the up-axis) rather than through the bounding-sphere center.
  const cloudBoxRef = useRef<{
    min: {x: number; y: number; z: number};
    max: {x: number; y: number; z: number};
  } | null>(null);
  // Ground reference grid: a THREE.Group added to the shared scene (so it also
  // appears in the ortho mini-views), rebuilt on load / up-axis change, and
  // shown/hidden via showGrid without a rebuild.
  const gridGroupRef = useRef<import('three').Group | null>(null);
  // Group holding world-space registration markers (added to the shared scene).
  const markerGroupRef = useRef<import('three').Group | null>(null);
  const rebuildGridRef = useRef<() => void>(() => {});
  const showGridRef = useRef(showGrid);
  showGridRef.current = showGrid;
  // Grid line opacity mirrored into a ref so rebuildGrid's closure reads the
  // current value when it repaints the grid material.
  const gridOpacityRef = useRef(gridOpacity);
  gridOpacityRef.current = gridOpacity;
  // Grid height override mirrored the same way — rebuildGrid places the grid
  // with it, and getGroundHeight reads it so ground snap stays on the grid.
  const gridHeightRef = useRef(gridHeight);
  gridHeightRef.current = gridHeight;
  // Scene up axis, mirrored into a ref so long-lived closures (animation loop,
  // pointer handlers) always read the current value without re-binding.
  const upAxisRef = useRef(upAxis);
  upAxisRef.current = upAxis;
  // Continuous-rotation toggle, mirrored for the same reason: the free-rotate
  // pointer handlers are bound once in the scene-init effect.
  const continuousRotationRef = useRef(continuousRotation);
  continuousRotationRef.current = continuousRotation;
  const orbitPivotModeRef = useRef(orbitPivotMode);
  orbitPivotModeRef.current = orbitPivotMode;
  // Which mouse button orbits: the left one, unless a tool draws with it (then
  // the right). Mirrors the mouseButtons effect for the orbit pointer handlers.
  const toolOwnsLeftRef = useRef(false);
  // The orbit gesture in flight (pivot in main-view px), read by
  // OrbitFeedbackOverlay after every frame. Null while not orbiting.
  const orbitFeedbackRef = useRef<OrbitFeedback | null>(null);
  const readOrbitFeedback = useCallback(() => orbitFeedbackRef.current, []);
  const [isReady, setIsReady] = useState(false);
  const [loadStage, setLoadStage] = useState<'parsing' | 'building' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Mirrors cloudRadiusRef as state: annotations usually arrive before the
  // (much larger) cloud download finishes, so world-sized decorations have to
  // resize once the cloud's true scale is known.
  const [cloudRadius, setCloudRadius] = useState(1);

  // CAD dimensions. The line materials and the plane-aligned text need per-frame
  // upkeep, so the render effect parks them here for the draw loop to pick up:
  // LineMaterial only draws correctly when `resolution` matches the viewport it
  // is about to be drawn into, and this canvas feeds four independent renderers
  // (main + three docked ortho views).
  const dimGroupRef = useRef<import('three').Group | null>(null);
  // 파생 자동 치수는 별도 그룹에 둔다 — 피킹 대상(dimGroupRef)에서 자연히 빠진다.
  const dimAutoGroupRef = useRef<import('three').Group | null>(null);
  const dimMaterialsRef = useRef<LineMaterialInstance[]>([]);
  const dimFacingsRef = useRef<DimensionTextFacing[]>([]);
  // Guide lines: their own scene group and line materials (kept separate from the
  // dimension refs so each render effect can reset its own without wiping the other).
  const guideGroupRef = useRef<import('three').Group | null>(null);
  const guideMaterialsRef = useRef<LineMaterialInstance[]>([]);

  // Transient "click on a point" hint when a vector-tool click misses the cloud.
  const [pickMiss, setPickMiss] = useState(false);
  const pickMissTimerRef = useRef<number | null>(null);
  const showPickMiss = useCallback(() => {
    setPickMiss(true);
    if (pickMissTimerRef.current) window.clearTimeout(pickMissTimerRef.current);
    pickMissTimerRef.current = window.setTimeout(() => setPickMiss(false), 1600);
  }, []);
  useEffect(() => {
    return () => {
      if (pickMissTimerRef.current) window.clearTimeout(pickMissTimerRef.current);
    };
  }, []);
  // Main-view projection (Blender-style toggle), persisted across samples.
  const [projection, setProjection] = useState<ProjectionMode>(() => {
    if (typeof window === 'undefined') return 'perspective';
    return window.localStorage.getItem(PROJECTION_KEY) === 'orthographic'
      ? 'orthographic'
      : 'perspective';
  });
  // Assigned by the scene init effect (the swap needs the live camera bindings).
  const switchProjectionRef = useRef<(mode: ProjectionMode) => void>(() => {});
  useEffect(() => {
    if (!isReady) return;
    window.localStorage.setItem(PROJECTION_KEY, projection);
    switchProjectionRef.current(projection);
  }, [isReady, projection]);

  const [orthoWidth, setOrthoWidth] = useState(() => {
    if (typeof window === 'undefined') return ORTHO_WIDTH_DEFAULT;
    const saved = Number(window.localStorage.getItem(ORTHO_WIDTH_KEY));
    return Number.isFinite(saved) && saved >= ORTHO_WIDTH_MIN
      ? Math.min(ORTHO_WIDTH_MAX, saved)
      : ORTHO_WIDTH_DEFAULT;
  });

  // Flex-grow weights for the stacked Top / Front / Side rows; the two dividers
  // between them are draggable to resize each view's share of the panel height.
  const [orthoRows, setOrthoRows] = useState<[number, number, number]>(() => {
    if (typeof window === 'undefined') return [1, 1, 1];
    try {
      const saved = JSON.parse(window.localStorage.getItem(ORTHO_ROWS_KEY) ?? '');
      if (
        Array.isArray(saved) &&
        saved.length === 3 &&
        saved.every(n => typeof n === 'number' && n > 0)
      ) {
        return saved as [number, number, number];
      }
    } catch {
      // fall through to default
    }
    return [1, 1, 1];
  });

  useEffect(() => {
    window.localStorage.setItem(ORTHO_WIDTH_KEY, String(orthoWidth));
  }, [orthoWidth]);

  useEffect(() => {
    window.localStorage.setItem(ORTHO_ROWS_KEY, JSON.stringify(orthoRows));
  }, [orthoRows]);

  // Drag the divider between the ortho panel and the main view to resize it.
  const handleOrthoResizeStart = (startX: number) => {
    const startWidth = orthoWidth;
    const onMove = (e: PointerEvent) => {
      const next = startWidth + (e.clientX - startX);
      setOrthoWidth(Math.min(ORTHO_WIDTH_MAX, Math.max(ORTHO_WIDTH_MIN, next)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Drag a horizontal divider (index 0 = Top/Front, 1 = Front/Side): shift weight
  // between the two adjacent rows proportional to the pointer's vertical travel.
  const handleOrthoRowResizeStart = (index: 0 | 1, startY: number) => {
    const panelHeight = orthoPanelRef.current?.clientHeight ?? 0;
    if (panelHeight <= 0) return;
    const start = [...orthoRows] as [number, number, number];
    const total = start[0] + start[1] + start[2];
    const onMove = (e: PointerEvent) => {
      const deltaFrac = ((e.clientY - startY) / panelHeight) * total;
      const a = start[index];
      const b = start[index + 1];
      const pair = a + b;
      const min = ORTHO_ROW_MIN * total;
      const nextA = Math.min(pair - min, Math.max(min, a + deltaFrac));
      const next = [...start] as [number, number, number];
      next[index] = nextA;
      next[index + 1] = pair - nextA;
      setOrthoRows(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Re-frame everything onto the cloud — exposed to the editor's fit-to-screen.
  const fitToView = () => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    fitMainCamera(
      ctx.camera,
      ctx.controls,
      cloudCenterRef.current,
      cloudRadiusRef.current,
      upAxisRef.current,
      mainAspect(ctx),
      zoomLimitDistances(
        mainFitDistance(cloudRadiusRef.current || 1),
        zoomLimitsRef.current
      )
    );
    for (const v of ctx.orthoViews) {
      fitOrthoCamera(
        v,
        cloudCenterRef.current,
        cloudRadiusRef.current,
        upAxisRef.current
      );
    }
    ctx.requestRedraw();
  };

  // Jump to an exact zoom % of the fit framing (see mainZoomPct) — the status
  // bar's zoom picker lands here.
  const setZoomPct = (pct: number) => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    applyZoomPct(ctx, cloudRadiusRef.current || 1, pct);
  };

  // Relative zoom for the editor's zoom in/out buttons: read the current % and
  // scale it, so both paths share one clamp.
  const zoomBy = (factor: number) => {
    const ctx = ctxRef.current;
    if (!ctx || !(factor > 0)) return;
    const radius = cloudRadiusRef.current || 1;
    const dist = ctx.camera.position.distanceTo(ctx.controls.target);
    applyZoomPct(ctx, radius, mainZoomPct(ctx.camera, dist, radius) * factor);
  };

  // exportSegmentation is defined further down; call it through a ref so the
  // handle can be created here without a temporal-dead-zone reference.
  const exportSegRef = useRef<() => SegmentationEntry[]>(() => []);
  const importLabelsRef = useRef<
    (labels: Int32Array, mapping?: Array<[number, string | null]>) => ImportLabelsResult
  >(() => ({
    status: 'no-cloud',
    applied: 0,
    total: 0,
  }));
  const applySegRef = useRef<
    (entries: SegmentationEntry[], mode: 'add' | 'replace') => ApplySegmentationResult
  >(() => ({status: 'no-cloud', applied: 0, total: 0}));
  const undoSegRef = useRef<() => boolean>(() => false);
  const redoSegRef = useRef<() => boolean>(() => false);
  const fitCuboidRef = useRef<() => boolean>(() => false);
  const snapCuboidRef = useRef<() => boolean>(() => false);
  const paintCuboidRef = useRef<() => CuboidPaintResult>(() => ({
    status: 'no_cuboid',
  }));
  // Dimension/guide placements live in effect closures (their preview cleanup
  // included), so the effects park a cancel here for cancelPendingShape.
  const cancelDimPlacementRef = useRef<() => boolean>(() => false);
  const cancelGuidePlacementRef = useRef<() => boolean>(() => false);
  useImperativeHandle(
    ref,
    () => ({
      fitToView,
      setZoomPct,
      zoomBy,
      exportSegmentation: () => exportSegRef.current(),
      segmentationChanged: () => segDirtyRef.current,
      importPointLabels: (labels, mapping) => importLabelsRef.current(labels, mapping),
      applySegmentation: (entries, mode) => applySegRef.current(entries, mode),
      undoSegmentation: () => undoSegRef.current(),
      redoSegmentation: () => redoSegRef.current(),
      fitSelectedCuboidToPoints: () => fitCuboidRef.current(),
      snapSelectedCuboidToGround: () => snapCuboidRef.current(),
      paintSelectedCuboidPoints: () => paintCuboidRef.current(),
      setCameraPreset: (view, opposite) =>
        setCameraPresetRef.current(view, opposite ?? false),
      setDefaultCuboidSize: (classId, dimensions) => {
        if (!classId) return false;
        if (
          dimensions.length !== 3 ||
          !dimensions.every(n => typeof n === 'number' && n > 0)
        ) {
          return false;
        }
        try {
          window.localStorage.setItem(
            cuboidSizeKey(classId),
            JSON.stringify(dimensions)
          );
          return true;
        } catch {
          return false;
        }
      },
      cancelPendingShape: () => {
        if (cancelDimPlacementRef.current()) return true;
        if (cancelGuidePlacementRef.current()) return true;
        if (pending3DRef.current.length === 0) return false;
        pending3DRef.current = [];
        if (previewGroupRef.current) clearGroup(previewGroupRef.current);
        ctxRef.current?.requestRedraw();
        return true;
      },
      getCloudClassification: () => classificationRef.current,
      clearInstance: instanceId => clearInstanceRef.current(instanceId),
      mergeInstances: (targetId, sourceIds) =>
        mergeInstancesRef.current(targetId, sourceIds),
      runAutoSegment: params => runAutoSegRef.current(params),
      clearAutoHidden: () => clearAutoHiddenRef.current(),
      captureSnapshot: async (maxSize = 1024) => {
        const ctx = ctxRef.current;
        if (!ctx) return null;
        // Render a fresh frame so the capture reflects the current camera and
        // labels (the renderer keeps its drawing buffer via preserveDrawingBuffer).
        ctx.renderer.render(ctx.scene, ctx.camera);
        const source = ctx.renderer.domElement;
        const sw = source.width;
        const sh = source.height;
        if (!sw || !sh) return null;
        const scale = Math.min(1, maxSize / Math.max(sw, sh));
        const dw = Math.max(1, Math.round(sw * scale));
        const dh = Math.max(1, Math.round(sh * scale));
        const out = document.createElement('canvas');
        out.width = dw;
        out.height = dh;
        const g = out.getContext('2d');
        if (!g) return null;
        g.drawImage(source, 0, 0, dw, dh);
        return await new Promise<Blob | null>(resolve =>
          out.toBlob(b => resolve(b), 'image/png')
        );
      },
    }),
    []
  );
  // Classification codes from the loaded file (LAS), for label import.
  const classificationRef = useRef<Int32Array | null>(null);
  const clearInstanceRef = useRef<(instanceId: number) => boolean>(() => false);
  const mergeInstancesRef = useRef<(targetId: number, sourceIds: number[]) => boolean>(
    () => false
  );
  const runAutoSegRef = useRef<
    (params: AutoSegmentRunParams) => Promise<AutoSegmentRunSummary | null>
  >(async () => null);
  const clearAutoHiddenRef = useRef<() => boolean>(() => false);

  // Axis-aligned camera presets. The top view keeps a slight tilt so the
  // camera's up vector never becomes parallel to the view direction (orbiting
  // stays stable without touching camera.up).
  const setCameraPresetRef = useRef<(v: 'top' | 'front' | 'side', o: boolean) => void>(
    () => {}
  );
  setCameraPresetRef.current = (view, opposite) => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    const c = cloudCenterRef.current;
    const r = cloudRadiusRef.current || 1;
    // A preset re-frames the cloud, so the ortho camera resets its zoom too.
    if (isOrthoCamera(ctx.camera)) {
      applyOrthoFrustum(ctx.camera, r, mainAspect(ctx));
      ctx.camera.zoom = 1;
    }
    const dist = frameDistance(ctx.camera, r);
    const isZ = upAxisRef.current === 'z';
    const s = opposite ? -1 : 1;
    let pos: [number, number, number];
    if (view === 'top') {
      const eps = dist * 0.12;
      pos = isZ ? [c.x, c.y - eps, c.z + s * dist] : [c.x, c.y + s * dist, c.z + eps];
    } else if (view === 'front') {
      pos = isZ ? [c.x, c.y - s * dist, c.z] : [c.x, c.y, c.z + s * dist];
    } else {
      pos = [c.x + s * dist, c.y, c.z];
    }
    ctx.camera.position.set(pos[0], pos[1], pos[2]);
    // Presets are canonical views — drop any roll picked up by free rotation.
    ctx.camera.up.set(0, isZ ? 0 : 1, isZ ? 1 : 0);
    applyClipping(ctx.camera, r);
    ctx.camera.updateProjectionMatrix();
    ctx.controls.target.set(c.x, c.y, c.z);
    ctx.camera.lookAt(c.x, c.y, c.z);
    ctx.controls.update();
    ctx.requestRedraw();
  };

  // ---- Navigation gizmo camera helpers (drive the on-canvas view cube) ----
  // Project the six world axes into the camera's view space so the gizmo can
  // place its balls (x/y in [-1,1], depth > 0 faces the viewer).
  const gizmoProject = useCallback((dirs: [number, number, number][]) => {
    const ctx = ctxRef.current;
    const THREE = threeRef.current;
    if (!ctx || !THREE) return null;
    const qInv = ctx.camera.quaternion.clone().invert();
    const v = new THREE.Vector3();
    return dirs.map(d => {
      v.set(d[0], d[1], d[2]).applyQuaternion(qInv);
      return {x: v.x, y: v.y, depth: v.z};
    });
  }, []);

  // Register a listener fired after every rendered frame (see the render loop).
  const frameSubscribe = useCallback((cb: () => void) => {
    frameListenersRef.current.add(cb);
    return () => {
      frameListenersRef.current.delete(cb);
    };
  }, []);

  // Project world points into main-view pixels so HTML overlays (issue pins) can
  // sit on top of the cloud. View-space z decides `inFront`: a point behind the
  // camera survives the perspective divide with mirrored x/y, so projecting
  // alone would place its marker at a plausible-looking wrong spot.
  const projectWorldPoints = useCallback(
    (points: readonly [number, number, number][]): ProjectedPoint[] | null => {
      const ctx = ctxRef.current;
      const THREE = threeRef.current;
      if (!ctx || !THREE) return null;
      const dom = ctx.renderer.domElement;
      const w = dom.clientWidth;
      const h = dom.clientHeight;
      // render() refreshes these, but a caller may project before the next
      // frame (a pin mounting on an idle camera) — recompute rather than read
      // a matrix left over from the previous camera pose.
      ctx.camera.updateMatrixWorld();
      ctx.camera.matrixWorldInverse.copy(ctx.camera.matrixWorld).invert();
      const v = new THREE.Vector3();
      const pm = ctx.camera.projectionMatrix.elements;
      return points.map(p => {
        v.set(p[0], p[1], p[2]).applyMatrix4(ctx.camera.matrixWorldInverse);
        const inFront = v.z < 0;
        // Clip-space w before the divide (perspective: -viewZ, ortho: 1) —
        // guide on-line snapping needs it to invert screen→world parameters.
        const clipW = pm[3] * v.x + pm[7] * v.y + pm[11] * v.z + pm[15];
        // applyMatrix4 divides by w, so this lands in NDC.
        v.applyMatrix4(ctx.camera.projectionMatrix);
        return {
          left: ((v.x + 1) / 2) * w,
          top: ((1 - v.y) / 2) * h,
          inFront,
          w: clipW,
        };
      });
    },
    []
  );

  // Orbit the main camera from the gizmo. Mirrors the viewport's own rotation:
  // trackball (screen-axis quaternion) while continuous rotation is on, else the
  // up-locked spherical orbit OrbitControls uses (pole-clamped, any up axis).
  // The gesture is anchored at its start and `gizmoOrbit` receives the TOTAL
  // pixel delta, so returning to the press point restores the starting view.
  const gizmoDragRef = useRef<{
    free: FreeOrbitDrag;
    spherical: SphericalOrbitDrag;
  } | null>(null);
  const gizmoOrbitStart = useCallback(() => {
    const ctx = ctxRef.current;
    const THREE = threeRef.current;
    if (!ctx || !THREE) return;
    const drags = (gizmoDragRef.current ??= {
      free: new FreeOrbitDrag(THREE),
      spherical: new SphericalOrbitDrag(THREE),
    });
    const {camera, controls} = ctx;
    if (continuousRotationRef.current) {
      drags.spherical.end();
      drags.free.begin(camera, controls.target);
    } else {
      const isZ = upAxisRef.current === 'z';
      drags.free.end();
      drags.spherical.begin(
        camera,
        controls.target,
        new THREE.Vector3(0, isZ ? 0 : 1, isZ ? 1 : 0)
      );
    }
  }, []);
  const gizmoOrbit = useCallback((dx: number, dy: number) => {
    const ctx = ctxRef.current;
    const drags = gizmoDragRef.current;
    if (!ctx || !drags) return;
    const {camera, controls} = ctx;
    const h = ctx.renderer.domElement.clientHeight || 1;
    const drag = drags.free.isActive ? drags.free : drags.spherical;
    if (drag.apply(camera, controls.target, dx, dy, h)) ctx.requestRedraw();
  }, []);
  const gizmoOrbitEnd = useCallback(() => {
    gizmoDragRef.current?.free.end();
    gizmoDragRef.current?.spherical.end();
  }, []);

  // Dolly the camera toward/away from the target (factor < 1 zooms in), clamped
  // to the orbit distance limits.
  const gizmoDolly = useCallback((factor: number) => {
    const ctx = ctxRef.current;
    const THREE = threeRef.current;
    if (!ctx || !THREE) return;
    const {camera, controls} = ctx;
    // Moving an ortho camera never changes its scale — zoom does.
    if (isOrthoCamera(camera)) {
      camera.zoom = Math.max(
        controls.minZoom,
        Math.min(controls.maxZoom, camera.zoom / factor)
      );
      camera.updateProjectionMatrix();
      ctx.requestRedraw();
      return;
    }
    const offset = new THREE.Vector3().copy(camera.position).sub(controls.target);
    if (offset.lengthSq() < 1e-12) return;
    const len = Math.max(
      controls.minDistance,
      Math.min(controls.maxDistance, offset.length() * factor)
    );
    offset.setLength(len);
    camera.position.copy(controls.target).add(offset);
    ctx.requestRedraw();
  }, []);

  // Pan the camera + target across the view plane by a pixel delta (matches
  // OrbitControls' screen-space pan scale at the target depth).
  const gizmoPan = useCallback((dx: number, dy: number) => {
    const ctx = ctxRef.current;
    const THREE = threeRef.current;
    if (!ctx || !THREE) return;
    const {camera, controls} = ctx;
    const h = ctx.renderer.domElement.clientHeight || 1;
    const dist = camera.position.distanceTo(controls.target);
    const worldPerPixel = viewHeightAt(camera, dist) / h;
    camera.updateMatrix();
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1);
    const pan = new THREE.Vector3()
      .addScaledVector(right, -dx * worldPerPixel)
      .addScaledVector(up, dy * worldPerPixel);
    camera.position.add(pan);
    controls.target.add(pan);
    ctx.requestRedraw();
  }, []);

  // Smoothly snap the camera to look down a clicked world axis. Position + up
  // are tweened; the per-frame controls.update() keeps the camera aimed at the
  // target, so no orientation interpolation is needed.
  const gizmoAlignAxis = useCallback((dir: [number, number, number]) => {
    const ctx = ctxRef.current;
    const THREE = threeRef.current;
    if (!ctx || !THREE) return;
    const {camera, controls} = ctx;
    const c = cloudCenterRef.current;
    const r = cloudRadiusRef.current || 1;
    const center = new THREE.Vector3(c.x, c.y, c.z);
    const d = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
    // Aligning to an axis keeps the current zoom (Blender does the same), so the
    // ortho camera only needs its orbit distance — its scale is unaffected.
    const dist = frameDistance(camera, r);
    const isZ = upAxisRef.current === 'z';
    // A stable up vector that is not parallel to the view axis.
    const up = new THREE.Vector3(0, isZ ? 0 : 1, isZ ? 1 : 0);
    if (Math.abs(d.dot(up)) > 0.9) up.set(0, 1, 0);
    if (Math.abs(d.dot(up)) > 0.9) up.set(0, 0, 1);
    const endPos = center.clone().addScaledVector(d, dist);
    const startPos = camera.position.clone();
    const startUp = camera.up.clone();

    controls.target.copy(center);
    applyClipping(camera, r);
    camera.updateProjectionMatrix();

    if (gizmoAnimRef.current !== null) {
      cancelAnimationFrame(gizmoAnimRef.current);
    } else {
      gizmoPrevEnabledRef.current = controls.enabled;
    }
    controls.enabled = false;
    const dur = 260;
    const start = performance.now();
    const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
    const step = (now: number) => {
      const cur = ctxRef.current;
      if (!cur) {
        gizmoAnimRef.current = null;
        return;
      }
      const raw = Math.min(1, (now - start) / dur);
      const e = ease(raw);
      camera.position.copy(startPos).lerp(endPos, e);
      camera.up.copy(startUp).lerp(up, e);
      if (camera.up.lengthSq() > 1e-8) camera.up.normalize();
      cur.requestRedraw();
      if (raw < 1) {
        gizmoAnimRef.current = requestAnimationFrame(step);
      } else {
        gizmoAnimRef.current = null;
        camera.position.copy(endPos);
        camera.up.copy(up);
        controls.enabled = gizmoPrevEnabledRef.current;
        camera.lookAt(center);
        controls.update();
        cur.requestRedraw();
      }
    };
    gizmoAnimRef.current = requestAnimationFrame(step);
  }, []);

  // ---- Screen-region point cloud segmentation (driven by the editor toolbar) ----
  // The active segmentation gesture is derived from the shared editor tool, so it
  // lives alongside select/pan/cuboid in the left ToolSidebar.
  const segMode: 'off' | 'lasso' | 'rect' =
    activeTool === 'segment-lasso'
      ? 'lasso'
      : activeTool === 'segment-rect'
        ? 'rect'
        : 'off';

  // Per-point class labels (0 = unlabeled, n = palette index n). Palette maps a
  // label value to a class id so labels stay stable as classes are added.
  const labelsRef = useRef<Uint16Array | null>(null);
  // Per-point instance ids (0 = none); painted alongside the class labels.
  const instancesRef = useRef<Uint16Array | null>(null);
  // Instance ids bundled with the sample file (Pointcept instance.npy), applied
  // automatically when its labels are imported.
  const instanceFileRef = useRef<Int32Array | null>(null);
  // Sparse per-gesture undo/redo patches over the labels buffer.
  const segHistoryRef = useRef(createSegHistory());
  const paletteRef = useRef<string[]>([]);
  const originalColorsRef = useRef<Float32Array | null>(null);
  const colorAttrRef = useRef<import('three').BufferAttribute | null>(null);
  // Scalar fields for the height/intensity colormap views. Ranges are computed
  // once per cloud so a full repaint stays a single normalize-and-map pass.
  const intensityRef = useRef<Float32Array | null>(null);
  // Texture view: per-point UVs from the file, the decoded texture image, and
  // the colors sampled from it (built lazily on first paint, cached until the
  // texture or cloud changes).
  const uvRef = useRef<Float32Array | null>(null);
  // Whether the current cloud carried its own UVs (PLY s/t); registration UVs
  // only fill in when it did not.
  const nativeUvRef = useRef(false);
  const textureBitmapRef = useRef<ImageBitmap | null>(null);
  const textureColorsRef = useRef<Float32Array | null>(null);
  const scalarRangesRef = useRef({
    minY: 0,
    maxY: 1,
    minZ: 0,
    maxZ: 1,
    minI: 0,
    maxI: 1,
  });
  // Per-point visibility: 1 = visible, 0 = hidden. Mirrored into a shader
  // attribute (fragment discard) and honored by selection + picking.
  const visMaskRef = useRef<Uint8Array | null>(null);
  // Display-only mask of points force-hidden by auto-segment runs (invalid /
  // plane / noise). ANDed into visibility, replaced per run, reset per cloud.
  const autoHiddenRef = useRef<Uint8Array | null>(null);
  // Guards against concurrent auto-segment runs on the same cloud.
  const autoSegBusyRef = useRef(false);
  const visAttrRef = useRef<import('three').BufferAttribute | null>(null);
  const segOverlayRef = useRef<HTMLCanvasElement | null>(null);
  const segDrawingRef = useRef(false);
  const segPolyRef = useRef<number[][]>([]);
  const segStartRef = useRef<{x: number; y: number} | null>(null);
  // Erase (clear labels) is the Shift modifier captured at gesture start.
  const segEraseRef = useRef(false);

  // Mirror reactive values into refs so the long-lived pointer listeners and the
  // projection loop always read the latest without re-binding every render.
  const segModeRef = useRef(segMode);
  const segViewRef = useRef(colorView);
  const activeClassIdRef = useRef(activeClassId);
  const classesRef = useRef(classes);
  const segmentationRef = useRef(segmentation);
  const onSegChangeRef = useRef(onSegmentationChange);
  // 지금 점 객체를 세운 뒤 사용자가 분할을 바꿨는가. 시퀀스에서 프레임을 떠날 때 바꾼 것만 내보낸다.
  const segDirtyRef = useRef(false);
  // 시퀀스에서 지금 세운 프레임. 단일 클라우드는 null 이다.
  const mountedFrameRef = useRef<number | null>(null);
  const onFrameLeaveRef = useRef(onFrameLeave);
  const markSegChanged = () => {
    segDirtyRef.current = true;
    onSegChangeRef.current?.();
  };
  // Tracks whether stored segmentation has been painted for the current cloud,
  // so a later prop change (e.g. query refetch) doesn't clobber in-progress edits.
  const segAppliedRef = useRef(false);
  const segVisibilityModeRef = useRef(segVisibilityMode);
  const hiddenSegClassIdsRef = useRef(hiddenSegClassIds);
  const segScopeRef = useRef(segSelectionScope);
  const onCloudLoadedRef = useRef(onCloudLoaded);
  const onFrameMountedRef = useRef(onFrameMounted);
  const annotationsRef = useRef(annotations);
  const selectedIdsRef = useRef(selectedIds);
  const onUpdateCuboidRef = useRef(onUpdateCuboid);
  const onUpdateVector3DRef = useRef(onUpdateVector3D);
  const sliceRangeRef = useRef(sliceRange);
  const onSegStatsRef = useRef(onSegStats);
  const activeSegInstanceRef = useRef(activeSegInstance);
  const highlightSegInstancesRef = useRef(highlightSegInstances);
  const colorModeRef = useRef(colorMode);
  const pickWorldModeRef = useRef(pickWorldMode);
  const onPickWorldPointRef = useRef(onPickWorldPoint);
  pickWorldModeRef.current = pickWorldMode;
  onPickWorldPointRef.current = onPickWorldPoint;
  sliceRangeRef.current = sliceRange;
  onSegStatsRef.current = onSegStats;
  activeSegInstanceRef.current = activeSegInstance;
  highlightSegInstancesRef.current = highlightSegInstances;
  colorModeRef.current = colorMode;
  annotationsRef.current = annotations;
  selectedIdsRef.current = selectedIds;
  onUpdateCuboidRef.current = onUpdateCuboid;
  onUpdateVector3DRef.current = onUpdateVector3D;
  onCloudLoadedRef.current = onCloudLoaded;
  onFrameMountedRef.current = onFrameMounted;
  segScopeRef.current = segSelectionScope;
  segModeRef.current = segMode;
  segViewRef.current = colorView;
  activeClassIdRef.current = activeClassId;
  classesRef.current = classes;
  segmentationRef.current = segmentation;
  onSegChangeRef.current = onSegmentationChange;
  onFrameLeaveRef.current = onFrameLeave;
  segVisibilityModeRef.current = segVisibilityMode;
  hiddenSegClassIdsRef.current = hiddenSegClassIds;

  const resolvePaletteIndex = useCallback((classId: string) => {
    const palette = paletteRef.current;
    const idx = palette.indexOf(classId);
    if (idx >= 0) return idx + 1;
    palette.push(classId);
    return palette.length;
  }, []);

  // Recolor the managed color buffer from the current labels + view. RGB view
  // shows the raw cloud; label view paints classes and dims unlabeled points.
  const repaintColors = useCallback((indices?: ArrayLike<number>) => {
    const attr = colorAttrRef.current;
    const labels = labelsRef.current;
    if (!attr || !labels) return;
    const arr = attr.array as Float32Array;
    const orig = originalColorsRef.current;
    const view = segViewRef.current;
    const palette = paletteRef.current;
    const classList = classesRef.current;
    const colorCache = new Map<number, [number, number, number]>();
    const classColorFor = (v: number): [number, number, number] => {
      const cached = colorCache.get(v);
      if (cached) return cached;
      const classId = palette[v - 1];
      const cls = classId ? classList.find(c => c.id === classId) : undefined;
      const rgb: [number, number, number] = cls
        ? hexToRgbFloat(cls.color)
        : [0.6, 0.6, 0.6];
      colorCache.set(v, rgb);
      return rgb;
    };
    // Instance tint: blend the class color toward a golden-angle hue so
    // neighboring instances of the same class separate visually.
    const byInstance = colorModeRef.current === 'instance';
    const instArr = instancesRef.current;
    // Selection highlight: the selected instances' points blend toward white
    // and everything else dims, so the pick reads in any color view.
    const highlightList = highlightSegInstancesRef.current;
    const highlightSet =
      instArr && highlightList.length > 0 ? new Set(highlightList) : null;
    const instCache = new Map<number, [number, number, number]>();
    const instanceColorFor = (v: number, inst: number): [number, number, number] => {
      const key = inst * 65536 + v;
      const cached = instCache.get(key);
      if (cached) return cached;
      const base = classColorFor(v);
      const hue = ((inst * 137.508) % 360) / 360;
      const hash = hslToRgb(hue, 0.85, 0.6);
      const rgb: [number, number, number] = [
        base[0] * 0.45 + hash[0] * 0.55,
        base[1] * 0.45 + hash[1] * 0.55,
        base[2] * 0.45 + hash[2] * 0.55,
      ];
      instCache.set(key, rgb);
      return rgb;
    };
    // Scalar-field views: normalize height (up-axis coordinate) or intensity
    // into 0..1 and map through the turbo colormap.
    const posArr = pointsRef.current?.geometry.attributes['position']?.array as
      Float32Array | undefined;
    const intensityArr = intensityRef.current;
    const ranges = scalarRangesRef.current;
    const isZUp = upAxisRef.current === 'z';
    const scalarView =
      view === 'height' && posArr
        ? 'height'
        : view === 'intensity' && intensityArr
          ? 'intensity'
          : null;
    const hMin = isZUp ? ranges.minZ : ranges.minY;
    const hSpan = (isZUp ? ranges.maxZ : ranges.maxY) - hMin || 1;
    const iSpan = ranges.maxI - ranges.minI || 1;
    // Texture view: sample the decoded image through the per-point UVs on the
    // first paint and cache the result (invalidated on texture/cloud change).
    let textureArr: Float32Array | null = null;
    if (view === 'texture') {
      textureArr = textureColorsRef.current;
      const uv = uvRef.current;
      const bitmap = textureBitmapRef.current;
      if (!textureArr && uv && bitmap && typeof document !== 'undefined') {
        const cnv = document.createElement('canvas');
        cnv.width = bitmap.width;
        cnv.height = bitmap.height;
        const ctx2d = cnv.getContext('2d');
        if (ctx2d) {
          ctx2d.drawImage(bitmap, 0, 0);
          const img = ctx2d.getImageData(0, 0, cnv.width, cnv.height);
          textureArr = sampleTextureColors(uv, img);
          textureColorsRef.current = textureArr;
        }
      }
    }
    const paint = (i: number) => {
      const v = labels[i];
      let r: number;
      let g: number;
      let b: number;
      if (view === 'label' && v > 0) {
        const inst = byInstance && instArr ? instArr[i] : 0;
        [r, g, b] = inst > 0 ? instanceColorFor(v, inst) : classColorFor(v);
      } else if (view === 'texture' && textureArr) {
        r = textureArr[i * 3];
        g = textureArr[i * 3 + 1];
        b = textureArr[i * 3 + 2];
      } else if (scalarView === 'height') {
        const coord = posArr![i * 3 + (isZUp ? 2 : 1)];
        [r, g, b] = scalarToRgb((coord - hMin) / hSpan);
      } else if (scalarView === 'intensity') {
        [r, g, b] = scalarToRgb((intensityArr![i] - ranges.minI) / iSpan);
      } else {
        const f = view === 'label' ? 0.4 : 1;
        r = (orig ? orig[i * 3] : 1) * f;
        g = (orig ? orig[i * 3 + 1] : 1) * f;
        b = (orig ? orig[i * 3 + 2] : 1) * f;
      }
      if (highlightSet) {
        if (highlightSet.has(instArr![i])) {
          r += (1 - r) * 0.5;
          g += (1 - g) * 0.5;
          b += (1 - b) * 0.5;
        } else {
          r *= 0.25;
          g *= 0.25;
          b *= 0.25;
        }
      }
      arr[i * 3] = r;
      arr[i * 3 + 1] = g;
      arr[i * 3 + 2] = b;
    };
    if (indices) {
      for (let k = 0; k < indices.length; k++) paint(indices[k]);
    } else {
      for (let i = 0; i < labels.length; i++) paint(i);
    }
    (attr as unknown as {needsUpdate: boolean}).needsUpdate = true;
  }, []);
  const repaintColorsRef = useRef(repaintColors);
  repaintColorsRef.current = repaintColors;

  // ---- GPU index picking (offscreen render target) ----------------------------
  // The pick scene is renderer-agnostic, so the same pass drives the main
  // perspective view AND each ortho mini-view — segmentation lassos run in
  // every view. Render targets are context-specific, so one is cached per
  // WebGLRenderer. Two sources feed it: the full-load cloud (one Points
  // sharing the cloud geometry) or, while streaming LOD, the currently visible
  // octree nodes (one Points per node, chained into a single index space via
  // uIndexBase so a decoded pixel still maps to exactly one point).
  const pickingRef = useRef<{
    scene: import('three').Scene;
    materials: import('three').RawShaderMaterial[];
    targets: Map<import('three').WebGLRenderer, import('three').WebGLRenderTarget>;
    /** Identity of the built scene: the full-load cloud geometry... */
    geometry: import('three').BufferGeometry | null;
    /** ...or the LOD runtime's pickable-node version. */
    lodVersion: number | null;
    /** Total pickable points — decoded indices at or beyond this are stale. */
    count: number;
    /** Decoded pick index → world-frame position. */
    lookup: (index: number) => [number, number, number] | null;
  } | null>(null);

  const disposePicking = useCallback(() => {
    const p = pickingRef.current;
    if (!p) return;
    for (const m of p.materials) m.dispose();
    for (const t of p.targets.values()) t.dispose();
    pickingRef.current = null;
  }, []);

  const makePickMaterial = useCallback(
    (THREE: typeof import('three'), indexBase: number, withVisibility: boolean) =>
      new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: PICK_VERTEX_SHADER,
        fragmentShader: PICK_FRAGMENT_SHADER,
        // The visibility attribute only exists on the full-load geometry.
        defines: withVisibility ? {USE_VISIBILITY: 1} : {},
        uniforms: {uPointSize: {value: 3}, uIndexBase: {value: indexBase}},
      }),
    []
  );

  // Lazily (re)build the picking scene for the current cloud, plus a target of
  // size w×h owned by `renderer`. Returns the scene + that renderer's target.
  const ensurePicking = useCallback(
    (
      THREE: typeof import('three'),
      renderer: import('three').WebGLRenderer,
      w: number,
      h: number
    ) => {
      const pts = pointsRef.current;
      const lod = lodRuntimeRef.current;
      let p = pickingRef.current;
      if (p) {
        // Rebuild when the source changed: another cloud geometry, or the LOD
        // node set moved on (a node arrived, got evicted or flipped visibility
        // — its geometry may already be disposed, so stale scenes must go).
        const stale = pts
          ? p.geometry !== pts.geometry
          : lod
            ? p.lodVersion !== lod.pickVersion
            : true;
        if (stale) {
          disposePicking();
          p = null;
        }
      }
      if (!p && pts) {
        const material = makePickMaterial(THREE, 0, true);
        const points = new THREE.Points(pts.geometry, material);
        points.frustumCulled = false;
        const scene = new THREE.Scene();
        scene.add(points);
        const pos = pts.geometry.attributes['position'];
        p = {
          scene,
          materials: [material],
          targets: new Map(),
          geometry: pts.geometry,
          lodVersion: null,
          count: pos.count,
          lookup: index =>
            index < 0 || index >= pos.count
              ? null
              : [pos.getX(index), pos.getY(index), pos.getZ(index)],
        };
        pickingRef.current = p;
      } else if (!p && lod) {
        const nodes = lod.pickNodes();
        if (nodes.length === 0) return null;
        const scene = new THREE.Scene();
        // Node positions are min-shifted for float32 precision; the group
        // restores the file frame exactly like the runtime's render group.
        const [mx, my, mz] = lod.header.min;
        const group = new THREE.Group();
        group.position.set(mx, my, mz);
        scene.add(group);
        const materials: import('three').RawShaderMaterial[] = [];
        const entries: Array<{
          base: number;
          count: number;
          geometry: import('three').BufferGeometry;
        }> = [];
        let base = 0;
        for (const node of nodes) {
          const material = makePickMaterial(THREE, base, false);
          materials.push(material);
          group.add(new THREE.Points(node.geometry, material));
          entries.push({base, count: node.count, geometry: node.geometry});
          base += node.count;
        }
        const total = base;
        p = {
          scene,
          materials,
          targets: new Map(),
          geometry: null,
          lodVersion: lod.pickVersion,
          count: total,
          lookup: index => {
            if (index < 0 || index >= total) return null;
            // Binary search the node whose index range contains `index`.
            let lo = 0;
            let hi = entries.length - 1;
            while (lo < hi) {
              const mid = (lo + hi + 1) >> 1;
              if (entries[mid].base <= index) lo = mid;
              else hi = mid - 1;
            }
            const entry = entries[lo];
            const pos = entry.geometry.getAttribute('position');
            const i = index - entry.base;
            return [pos.getX(i) + mx, pos.getY(i) + my, pos.getZ(i) + mz];
          },
        };
        pickingRef.current = p;
      }
      if (!p) return null;
      // Slightly inflated size keeps small points clickable on hiDPI screens.
      const size = Math.max(3, pointSize);
      for (const m of p.materials) m.uniforms['uPointSize'].value = size;
      let target = p.targets.get(renderer);
      if (!target) {
        target = new THREE.WebGLRenderTarget(w, h, {depthBuffer: true});
        target.texture.generateMipmaps = false;
        p.targets.set(renderer, target);
      }
      if (target.width !== w || target.height !== h) target.setSize(w, h);
      return {scene: p.scene, target};
    },
    [disposePicking, makePickMaterial, pointSize]
  );

  // Render the picking pass with an arbitrary renderer + camera and read back a
  // rect given in that view's CSS coordinates (top-left origin). Returned rows
  // follow WebGL bottom-up order. `cssW`/`cssH` are the view canvas CSS size.
  const readPickingRectFor = useCallback(
    (
      THREE: typeof import('three'),
      renderer: import('three').WebGLRenderer,
      camera: import('three').Camera,
      cssW: number,
      cssH: number,
      x: number,
      y: number,
      w: number,
      h: number
    ) => {
      const tw = Math.max(1, Math.round(cssW));
      const th = Math.max(1, Math.round(cssH));
      const ep = ensurePicking(THREE, renderer, tw, th);
      if (!ep) return null;
      const {scene, target} = ep;
      const prevTarget = renderer.getRenderTarget();
      const prevClearColor = new THREE.Color();
      renderer.getClearColor(prevClearColor);
      const prevClearAlpha = renderer.getClearAlpha();
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, camera);
      const rx = Math.max(0, Math.min(tw - 1, Math.floor(x)));
      const ryTop = Math.max(0, Math.min(th - 1, Math.floor(y)));
      const rw = Math.max(1, Math.min(tw - rx, Math.ceil(w)));
      const rh = Math.max(1, Math.min(th - ryTop, Math.ceil(h)));
      const buf = new Uint8Array(rw * rh * 4);
      renderer.readRenderTargetPixels(target, rx, th - (ryTop + rh), rw, rh, buf);
      renderer.setRenderTarget(prevTarget);
      renderer.setClearColor(prevClearColor, prevClearAlpha);
      return {buf, rx, ryTop, rw, rh};
    },
    [ensurePicking]
  );
  const readPickingRectForRef = useRef(readPickingRectFor);
  readPickingRectForRef.current = readPickingRectFor;

  // Main perspective view convenience wrapper (used by the vector tools and the
  // cuboid ghost placement, which only ever pick in the main canvas).
  const readPickingRect = useCallback(
    (THREE: typeof import('three'), x: number, y: number, w: number, h: number) => {
      const ctx = ctxRef.current;
      if (!ctx) return null;
      const rect = ctx.renderer.domElement.getBoundingClientRect();
      return readPickingRectFor(
        THREE,
        ctx.renderer,
        ctx.camera,
        rect.width,
        rect.height,
        x,
        y,
        w,
        h
      );
    },
    [readPickingRectFor]
  );
  const readPickingRectRef = useRef(readPickingRect);
  readPickingRectRef.current = readPickingRect;

  // Nearest visible cloud point around a canvas CSS position via the picking
  // pass (full-load cloud or streaming-LOD nodes alike). Shared by the vector
  // tools, the dimension/guide snap and the cuboid ghost placement.
  const pickCloudPointAt = useCallback(
    (
      THREE: typeof import('three'),
      cx: number,
      cy: number,
      radius = 6
    ): import('three').Vector3 | null => {
      const res = readPickingRect(
        THREE,
        cx - radius,
        cy - radius,
        radius * 2 + 1,
        radius * 2 + 1
      );
      const picking = pickingRef.current;
      if (!res || !picking) return null;
      const {buf, rx, ryTop, rw, rh} = res;
      let best = -1;
      let bestD = Infinity;
      for (let row = 0; row < rh; row++) {
        const py = ryTop + rh - 1 - row + 0.5;
        for (let col = 0; col < rw; col++) {
          const idx = decodePickIndex(buf, (row * rw + col) * 4);
          if (idx < 0 || idx >= picking.count) continue;
          const dx = rx + col + 0.5 - cx;
          const dy = py - cy;
          const d = dx * dx + dy * dy;
          if (d < bestD) {
            bestD = d;
            best = idx;
          }
        }
      }
      if (best < 0) return null;
      const world = picking.lookup(best);
      return world ? new THREE.Vector3(world[0], world[1], world[2]) : null;
    },
    [readPickingRect]
  );
  const pickCloudPointAtRef = useRef(pickCloudPointAt);
  pickCloudPointAtRef.current = pickCloudPointAt;

  // Ground height per up axis. The ground is DEFINED as the plane the
  // reference grid draws at: the user's grid-height setting when present,
  // else the cloud's bottom face — exactly what rebuildGrid renders, so
  // ground snapping and cuboid grounding always land on the visible grid.
  const getGroundHeight = useCallback((axis: 'y' | 'z'): number => {
    const override = gridHeightRef.current;
    if (typeof override === 'number') return override;
    const box = cloudBoxRef.current;
    if (box) return axis === 'z' ? box.min.z : box.min.y;
    // No bounds yet: match rebuildGrid's fallback (centre minus radius).
    const c = cloudCenterRef.current;
    return (axis === 'z' ? c.z : c.y) - (cloudRadiusRef.current || 1);
  }, []);
  const getGroundHeightRef = useRef(getGroundHeight);
  getGroundHeightRef.current = getGroundHeight;

  /** The single selected cuboid annotation, if any. */
  const selectedCuboid = () => {
    const selIds = selectedIdsRef.current ?? [];
    return (annotationsRef.current ?? []).find(
      a => a.geometryType === 'cuboid' && selIds.includes(a.id)
    );
  };

  // Fit the selected cuboid to the yaw-aligned tight bounds of the points it
  // (slightly expanded) contains. Pure math over the flat positions array —
  // O(N) once per invocation, never per frame.
  const fitSelectedCuboid = useCallback((): boolean => {
    const onUpdate = onUpdateCuboidRef.current;
    const ann = selectedCuboid();
    const posArr = pointsRef.current?.geometry.attributes['position']?.array as
      Float32Array | undefined;
    if (!ann || !onUpdate || !posArr) return false;
    const g = ann.geometry as CuboidGeometry;
    const isZ = upAxisRef.current === 'z';
    const yaw = isZ ? g.rotation[2] : g.rotation[1];
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const [cx, cy, cz] = g.position;
    // Expanded half-extents: 10% plus a small absolute margin.
    const half = (d: number) => d / 2 + Math.max(0.05, d * 0.1);
    const hx = half(g.dimensions[0]);
    const hy = half(g.dimensions[1]);
    const hz = half(g.dimensions[2]);
    let min0 = Infinity;
    let max0 = -Infinity;
    let min1 = Infinity;
    let max1 = -Infinity;
    let min2 = Infinity;
    let max2 = -Infinity;
    let n = 0;
    const count = Math.floor(posArr.length / 3);
    for (let i = 0; i < count; i++) {
      const dx = posArr[i * 3] - cx;
      const dy = posArr[i * 3 + 1] - cy;
      const dz = posArr[i * 3 + 2] - cz;
      let l0: number;
      let l1: number;
      let l2: number;
      if (isZ) {
        // Yaw about Z: local = R_z(-yaw) · d.
        l0 = cosY * dx + sinY * dy;
        l1 = -sinY * dx + cosY * dy;
        l2 = dz;
      } else {
        // Yaw about Y: local = R_y(-yaw) · d.
        l0 = cosY * dx - sinY * dz;
        l1 = dy;
        l2 = sinY * dx + cosY * dz;
      }
      if (Math.abs(l0) > hx || Math.abs(l1) > hy || Math.abs(l2) > hz) continue;
      if (l0 < min0) min0 = l0;
      if (l0 > max0) max0 = l0;
      if (l1 < min1) min1 = l1;
      if (l1 > max1) max1 = l1;
      if (l2 < min2) min2 = l2;
      if (l2 > max2) max2 = l2;
      n++;
    }
    if (n < 5) return false;
    const dims: [number, number, number] = [
      Math.max(0.05, max0 - min0),
      Math.max(0.05, max1 - min1),
      Math.max(0.05, max2 - min2),
    ];
    const o0 = (min0 + max0) / 2;
    const o1 = (min1 + max1) / 2;
    const o2 = (min2 + max2) / 2;
    // World center = old center + R(+yaw) · local offset.
    const position: [number, number, number] = isZ
      ? [cx + cosY * o0 - sinY * o1, cy + sinY * o0 + cosY * o1, cz + o2]
      : [cx + cosY * o0 + sinY * o2, cy + o1, cz - sinY * o0 + cosY * o2];
    onUpdate(ann.id, {position, dimensions: dims, rotation: g.rotation});
    return true;
  }, []);
  fitCuboidRef.current = fitSelectedCuboid;

  // Drop the selected cuboid's bottom face onto the lowest point under its
  // footprint (falling back to the estimated ground height).
  const snapSelectedCuboid = useCallback((): boolean => {
    const onUpdate = onUpdateCuboidRef.current;
    const ann = selectedCuboid();
    if (!ann || !onUpdate) return false;
    const g = ann.geometry as CuboidGeometry;
    const isZ = upAxisRef.current === 'z';
    const axis: 'y' | 'z' = isZ ? 'z' : 'y';
    let ground = getGroundHeightRef.current(axis);
    const posArr = pointsRef.current?.geometry.attributes['position']?.array as
      Float32Array | undefined;
    if (posArr) {
      // Conservative AABB footprint (half horizontal diagonal covers any yaw).
      const dOther = isZ ? g.dimensions[1] : g.dimensions[2];
      const r = Math.hypot(g.dimensions[0], dOther) / 2;
      const cOther = isZ ? g.position[1] : g.position[2];
      const stats = footprintStats(
        posArr,
        axis,
        g.position[0] - r,
        g.position[0] + r,
        cOther - r,
        cOther + r
      );
      if (stats.count >= 5 && stats.minUp !== undefined) ground = stats.minUp;
    }
    const position: [number, number, number] = [...g.position];
    if (isZ) position[2] = ground + g.dimensions[2] / 2;
    else position[1] = ground + g.dimensions[1] / 2;
    onUpdate(ann.id, {position, dimensions: g.dimensions, rotation: g.rotation});
    return true;
  }, []);
  snapCuboidRef.current = snapSelectedCuboid;

  // Paint the visible points inside the selected cuboid as one segmentation
  // instance. The cuboid → instance mapping is remembered for the session so
  // painting the same box again rewrites its instance (releasing the points
  // that fell outside) instead of stacking a new object each time.
  const cuboidInstanceRef = useRef(new Map<string, number>());
  const paintSelectedCuboidPoints = useCallback((): CuboidPaintResult => {
    const ann = selectedCuboid();
    const labels = labelsRef.current;
    const instances = instancesRef.current;
    const posArr = pointsRef.current?.geometry.attributes['position']?.array as
      Float32Array | undefined;
    if (!ann || !labels || !instances || !posArr) return {status: 'no_cuboid'};
    const classId = resolveCuboidPaintClassId(
      classesRef.current,
      ann.classId,
      activeClassIdRef.current
    );
    if (!classId) return {status: 'no_class'};
    // Hidden points are never painted — same rule as the region tools.
    const inside = pointsInCuboid(posArr, ann.geometry as CuboidGeometry, {
      visibility: visMaskRef.current,
    });
    if (inside.length === 0) return {status: 'no_points'};
    const value = resolvePaletteIndex(classId);
    let instValue = cuboidInstanceRef.current.get(ann.id) ?? 0;
    const reused = instValue > 0;
    if (!reused) {
      let maxInst = 0;
      for (let i = 0; i < instances.length; i++) {
        if (instances[i] > maxInst) maxInst = instances[i];
      }
      instValue = Math.min(maxInst + 1, 65535);
    }
    const changed: number[] = [];
    const prevValues: number[] = [];
    const prevInstances: number[] = [];
    const nextValues: number[] = [];
    const nextInstances: number[] = [];
    const write = (i: number, nextValue: number, nextInst: number) => {
      if (labels[i] === nextValue && instances[i] === nextInst) return;
      changed.push(i);
      prevValues.push(labels[i]);
      prevInstances.push(instances[i]);
      nextValues.push(nextValue);
      nextInstances.push(nextInst);
      labels[i] = nextValue;
      instances[i] = nextInst;
    };
    if (reused) {
      // Release what this box painted earlier and now lies outside it.
      const keep = new Uint8Array(labels.length);
      for (let k = 0; k < inside.length; k++) keep[inside[k]] = 1;
      for (let i = 0; i < instances.length; i++) {
        if (instances[i] === instValue && keep[i] === 0) write(i, 0, 0);
      }
    }
    for (let k = 0; k < inside.length; k++) write(inside[k], value, instValue);
    cuboidInstanceRef.current.set(ann.id, instValue);
    if (changed.length > 0) {
      pushSegPatch(segHistoryRef.current, {
        indices: Uint32Array.from(changed),
        prev: Uint16Array.from(prevValues),
        next: Uint16Array.from(nextValues),
        prevInstance: Uint16Array.from(prevInstances),
        nextInstance: Uint16Array.from(nextInstances),
      });
      repaintColors(changed);
      updateVisibilityRef.current();
      ctxRef.current?.requestRedraw();
      segAppliedRef.current = true;
      markSegChanged();
    }
    return {status: 'ok', painted: inside.length, instanceId: instValue};
  }, [repaintColors, resolvePaletteIndex]);
  paintCuboidRef.current = paintSelectedCuboidPoints;

  // Recompute the per-point visibility mask from the current labels + display
  // rules and upload it to the shader attribute. O(N), so it runs only at
  // gesture end or when the rules change — never per frame.
  const updateVisibility = useCallback(() => {
    const labels = labelsRef.current;
    const attr = visAttrRef.current;
    if (!labels || !attr) return;
    const palette = paletteRef.current;
    const hiddenValues = new Set<number>();
    for (const id of hiddenSegClassIdsRef.current ?? []) {
      const idx = palette.indexOf(id);
      if (idx >= 0) hiddenValues.add(idx + 1);
    }
    const mask = computeVisibilityMask(
      labels,
      segVisibilityModeRef.current ?? 'all',
      hiddenValues,
      visMaskRef.current ?? undefined
    );
    // Elevation slice: hide points outside the normalized up-axis window.
    const slice = sliceRangeRef.current;
    const posArr = pointsRef.current?.geometry.attributes['position']?.array as
      Float32Array | undefined;
    if (slice && posArr && (slice[0] > 0.001 || slice[1] < 0.999)) {
      const ranges = scalarRangesRef.current;
      const isZ = upAxisRef.current === 'z';
      const min = isZ ? ranges.minZ : ranges.minY;
      const span = (isZ ? ranges.maxZ : ranges.maxY) - min || 1;
      const lo = min + slice[0] * span;
      const hi = min + slice[1] * span;
      const off = isZ ? 2 : 1;
      for (let i = 0; i < mask.length; i++) {
        if (mask[i] === 0) continue;
        const v = posArr[i * 3 + off];
        if (v < lo || v > hi) mask[i] = 0;
      }
    }
    // Auto-segment display hiding (invalid / plane / noise) wins last.
    const autoHidden = autoHiddenRef.current;
    if (autoHidden && autoHidden.length === mask.length) {
      for (let i = 0; i < mask.length; i++) {
        if (autoHidden[i]) mask[i] = 0;
      }
    }
    visMaskRef.current = mask;
    const arr = attr.array as Float32Array;
    // Upload + label statistics in the same O(N) pass.
    let labeled = 0;
    const byValue = new Uint32Array(palette.length + 1);
    const instArr = instancesRef.current;
    const byInstance = new Map<number, {value: number; count: number}>();
    for (let i = 0; i < mask.length; i++) {
      arr[i] = mask[i];
      const v = labels[i];
      if (v > 0) {
        labeled++;
        if (v < byValue.length) byValue[v]++;
        const inst = instArr ? instArr[i] : 0;
        if (inst > 0) {
          const e = byInstance.get(inst);
          if (e) {
            e.count++;
          } else {
            byInstance.set(inst, {value: v, count: 1});
          }
        }
      }
    }
    onSegStatsRef.current?.({
      total: labels.length,
      labeled,
      byClass: palette
        .map((classId, k) => ({classId, count: byValue[k + 1]}))
        .filter(e => e.count > 0),
      instances: [...byInstance.entries()]
        .map(([instanceId, e]) => ({
          instanceId,
          classId: palette[e.value - 1] ?? '',
          count: e.count,
        }))
        .sort((a, b) => a.instanceId - b.instanceId),
    });
    (attr as unknown as {needsUpdate: boolean}).needsUpdate = true;
    ctxRef.current?.requestRedraw();
  }, []);
  const updateVisibilityRef = useRef(updateVisibility);
  updateVisibilityRef.current = updateVisibility;

  // Re-derive visibility when the display rules change. rAF-collapsed so
  // dragging the slice slider costs at most one O(N) pass per frame.
  useEffect(() => {
    const raf = requestAnimationFrame(() => updateVisibility());
    return () => cancelAnimationFrame(raf);
  }, [
    segVisibilityMode,
    hiddenSegClassIds,
    sliceRange,
    upAxis,
    isReady,
    updateVisibility,
  ]);

  // Paint stored point_segmentation annotations into the labels buffer and
  // repaint. No-op (and unmarked) when there is nothing stored yet, so a later
  // arrival of the annotations still triggers the one-time load.
  const applyStoredSegmentation = useCallback(() => {
    const labels = labelsRef.current;
    if (!labels) return;
    const segs = segmentationRef.current ?? [];
    if (segs.length === 0) return;
    labels.fill(0);
    const instances = instancesRef.current;
    instances?.fill(0);
    for (const seg of segs) {
      const g = seg.geometry;
      if (!g || typeof g.rle !== 'string') continue;
      const mask = rleToMask(g.rle, g.count ?? labels.length);
      const value = resolvePaletteIndex(seg.classId);
      const inst = g.instanceId ?? 0;
      const n = Math.min(mask.length, labels.length);
      for (let i = 0; i < n; i++) {
        if (!mask[i]) continue;
        labels[i] = value;
        if (instances && inst > 0) instances[i] = inst;
      }
    }
    repaintColors();
    updateVisibilityRef.current();
    ctxRef.current?.requestRedraw();
    segAppliedRef.current = true;
    // Loading stored labels is not a user gesture — start history fresh.
    segHistoryRef.current = createSegHistory();
  }, [resolvePaletteIndex, repaintColors]);
  const applyStoredSegmentationRef = useRef(applyStoredSegmentation);
  applyStoredSegmentationRef.current = applyStoredSegmentation;

  // Apply an imported per-point label array. Integer L maps to the L-th
  // point_segmentation class (0-based); out-of-range values are left unlabeled.
  const importPointLabels = useCallback(
    (
      fileLabels: Int32Array,
      mapping?: Array<[number, string | null]>
    ): ImportLabelsResult => {
      const labels = labelsRef.current;
      if (!labels) return {status: 'no-cloud', applied: 0, total: 0};
      if (fileLabels.length !== labels.length) {
        return {
          status: 'count-mismatch',
          applied: 0,
          total: labels.length,
          fileCount: fileLabels.length,
        };
      }
      const segClasses = classesRef.current.filter(
        c => c.geometry_type === 'point_segmentation'
      );
      // Explicit mapping (file value → class id) beats the fragile positional
      // convention; entries mapped to null are skipped (left unlabeled).
      const explicit = mapping ? new Map(mapping) : null;
      // Instance ids bundled with the sample (Pointcept instance.npy) ride
      // along automatically for every point the import labels.
      const instances = instancesRef.current;
      const fileInstances =
        instanceFileRef.current && instanceFileRef.current.length === labels.length
          ? instanceFileRef.current
          : null;
      // Snapshot the state the import overwrites so it is one undoable gesture.
      const before = Uint16Array.from(labels);
      const beforeInst = instances ? Uint16Array.from(instances) : null;
      labels.fill(0);
      instances?.fill(0);
      let applied = 0;
      for (let i = 0; i < labels.length; i++) {
        const value = fileLabels[i];
        let classId: string | null | undefined;
        if (explicit) {
          classId = explicit.get(value);
        } else if (value >= 0 && value < segClasses.length) {
          classId = segClasses[value].id;
        }
        if (!classId) continue;
        labels[i] = resolvePaletteIndex(classId);
        if (instances && fileInstances) {
          // Instance files use -1/0 for "none"; clamp into the uint16 range.
          const inst = fileInstances[i];
          instances[i] = inst > 0 && inst < 65536 ? inst : 0;
        }
        applied++;
      }
      const changed: number[] = [];
      for (let i = 0; i < labels.length; i++) {
        if (
          labels[i] !== before[i] ||
          (instances && beforeInst && instances[i] !== beforeInst[i])
        ) {
          changed.push(i);
        }
      }
      if (changed.length > 0) {
        const patch = {
          indices: Uint32Array.from(changed),
          prev: new Uint16Array(changed.length),
          next: new Uint16Array(changed.length),
          prevInstance: new Uint16Array(changed.length),
          nextInstance: new Uint16Array(changed.length),
        };
        for (let k = 0; k < changed.length; k++) {
          patch.prev[k] = before[changed[k]];
          patch.next[k] = labels[changed[k]];
          if (beforeInst) patch.prevInstance[k] = beforeInst[changed[k]];
          if (instances) patch.nextInstance[k] = instances[changed[k]];
        }
        pushSegPatch(segHistoryRef.current, patch);
      }
      repaintColors();
      updateVisibilityRef.current();
      ctxRef.current?.requestRedraw();
      segAppliedRef.current = true;
      markSegChanged();
      return {status: 'ok', applied, total: labels.length};
    },
    [resolvePaletteIndex, repaintColors]
  );
  importLabelsRef.current = importPointLabels;

  // Paint prepared entries (AI labeling results already mapped to dataset
  // classes) into the labels/instances buffers. Same bookkeeping as
  // importPointLabels — one undoable patch, repaint, stats, dirty flag — but the
  // input is the persisted shape, and `add` keeps what is outside the entries.
  const applySegmentation = useCallback(
    (
      entries: SegmentationEntry[],
      mode: 'add' | 'replace'
    ): ApplySegmentationResult => {
      const labels = labelsRef.current;
      if (!labels) return {status: 'no-cloud', applied: 0, total: 0};
      const total = labels.length;
      for (const entry of entries) {
        if (entry.geometry.count !== total) {
          return {status: 'count-mismatch', applied: 0, total};
        }
      }
      const instances = instancesRef.current;
      const before = Uint16Array.from(labels);
      const beforeInst = instances ? Uint16Array.from(instances) : null;
      if (mode === 'replace') {
        labels.fill(0);
        instances?.fill(0);
      }
      let applied = 0;
      for (const entry of entries) {
        const g = entry.geometry;
        if (typeof g.rle !== 'string') continue;
        const mask = rleToMask(g.rle, total);
        const value = resolvePaletteIndex(entry.classId);
        // Entries without an instance are semantic: they also clear a stale
        // instance id on the points they cover, as the eraser does.
        const inst =
          g.instanceId && g.instanceId > 0 && g.instanceId < 65536 ? g.instanceId : 0;
        const n = Math.min(mask.length, total);
        for (let i = 0; i < n; i++) {
          if (!mask[i]) continue;
          labels[i] = value;
          if (instances) instances[i] = inst;
          applied++;
        }
      }
      const changed: number[] = [];
      for (let i = 0; i < total; i++) {
        if (
          labels[i] !== before[i] ||
          (instances && beforeInst && instances[i] !== beforeInst[i])
        ) {
          changed.push(i);
        }
      }
      if (changed.length > 0) {
        const patch = {
          indices: Uint32Array.from(changed),
          prev: new Uint16Array(changed.length),
          next: new Uint16Array(changed.length),
          prevInstance: new Uint16Array(changed.length),
          nextInstance: new Uint16Array(changed.length),
        };
        for (let k = 0; k < changed.length; k++) {
          patch.prev[k] = before[changed[k]];
          patch.next[k] = labels[changed[k]];
          if (beforeInst) patch.prevInstance[k] = beforeInst[changed[k]];
          if (instances) patch.nextInstance[k] = instances[changed[k]];
        }
        pushSegPatch(segHistoryRef.current, patch);
      }
      repaintColors();
      updateVisibilityRef.current();
      ctxRef.current?.requestRedraw();
      segAppliedRef.current = true;
      if (changed.length > 0) markSegChanged();
      return {status: 'ok', applied, total};
    },
    [resolvePaletteIndex, repaintColors]
  );
  applySegRef.current = applySegmentation;

  // Read the current labels back as RLE-encoded annotations: one per class for
  // instance-less points, plus one per (class, instance) pair.
  const exportSegmentation = useCallback((): SegmentationEntry[] => {
    const labels = labelsRef.current;
    const palette = paletteRef.current;
    if (!labels) return [];
    const instances = instancesRef.current;
    const count = labels.length;
    const out: SegmentationEntry[] = [];
    // Distinct (value, instance) pairs, keyed value*65536+instance.
    const pairs = new Set<number>();
    for (let i = 0; i < count; i++) {
      if (labels[i] > 0) pairs.add(labels[i] * 65536 + (instances ? instances[i] : 0));
    }
    const sorted = [...pairs].sort((a, b) => a - b);
    for (const key of sorted) {
      const v = Math.floor(key / 65536);
      const inst = key % 65536;
      const classId = palette[v - 1];
      if (!classId) continue;
      const mask = new Uint8Array(count);
      for (let i = 0; i < count; i++) {
        if (labels[i] === v && (instances ? instances[i] : 0) === inst) mask[i] = 1;
      }
      out.push({
        classId,
        geometry: {
          rle: maskToRle(mask),
          count,
          ...(inst > 0 ? {instanceId: inst} : {}),
        },
      });
    }
    return out;
  }, []);
  exportSegRef.current = exportSegmentation;

  // Undo/redo the last segmentation gesture; repaints only the touched points.
  const applySegHistory = useCallback(
    (direction: 'undo' | 'redo'): boolean => {
      const labels = labelsRef.current;
      if (!labels) return false;
      const instances = instancesRef.current ?? undefined;
      const indices =
        direction === 'undo'
          ? undoSegPatch(segHistoryRef.current, labels, instances)
          : redoSegPatch(segHistoryRef.current, labels, instances);
      if (!indices) return false;
      repaintColors(indices);
      updateVisibilityRef.current();
      ctxRef.current?.requestRedraw();
      segAppliedRef.current = true;
      markSegChanged();
      return true;
    },
    [repaintColors]
  );
  undoSegRef.current = () => applySegHistory('undo');
  redoSegRef.current = () => applySegHistory('redo');

  // Clear every point of one instance as a single undoable gesture.
  const clearInstance = useCallback(
    (instanceId: number): boolean => {
      const labels = labelsRef.current;
      const instances = instancesRef.current;
      if (!labels || !instances || instanceId <= 0) return false;
      const changed: number[] = [];
      const prevValues: number[] = [];
      const prevInstances: number[] = [];
      for (let i = 0; i < instances.length; i++) {
        if (instances[i] !== instanceId) continue;
        changed.push(i);
        prevValues.push(labels[i]);
        prevInstances.push(instances[i]);
        labels[i] = 0;
        instances[i] = 0;
      }
      if (changed.length === 0) return false;
      pushSegPatch(segHistoryRef.current, {
        indices: Uint32Array.from(changed),
        prev: Uint16Array.from(prevValues),
        next: new Uint16Array(changed.length),
        prevInstance: Uint16Array.from(prevInstances),
        nextInstance: new Uint16Array(changed.length),
      });
      repaintColors(changed);
      updateVisibilityRef.current();
      ctxRef.current?.requestRedraw();
      segAppliedRef.current = true;
      markSegChanged();
      return true;
    },
    [repaintColors]
  );
  clearInstanceRef.current = clearInstance;

  // Merge instances: rewrite every point of the sources to the target id as a
  // single undoable gesture. Labels stay untouched — only instance ids move.
  const mergeInstances = useCallback(
    (targetId: number, sourceIds: number[]): boolean => {
      const labels = labelsRef.current;
      const instances = instancesRef.current;
      if (!labels || !instances || targetId <= 0) return false;
      const sources = new Set(sourceIds.filter(id => id > 0 && id !== targetId));
      if (sources.size === 0) return false;
      const changed: number[] = [];
      const prevValues: number[] = [];
      const prevInstances: number[] = [];
      for (let i = 0; i < instances.length; i++) {
        if (!sources.has(instances[i])) continue;
        changed.push(i);
        prevValues.push(labels[i]);
        prevInstances.push(instances[i]);
        instances[i] = targetId;
      }
      if (changed.length === 0) return false;
      pushSegPatch(segHistoryRef.current, {
        indices: Uint32Array.from(changed),
        prev: Uint16Array.from(prevValues),
        next: Uint16Array.from(prevValues),
        prevInstance: Uint16Array.from(prevInstances),
        nextInstance: new Uint16Array(changed.length).fill(targetId),
      });
      repaintColors(changed);
      updateVisibilityRef.current();
      ctxRef.current?.requestRedraw();
      segAppliedRef.current = true;
      markSegChanged();
      return true;
    },
    [repaintColors]
  );
  mergeInstancesRef.current = mergeInstances;

  // Run the auto-segmentation pipeline in the worker and paint the outcome.
  // Clusters become fresh instances of the target class (largest cluster gets
  // the lowest id); the plane is hidden/labeled per the options; invalid and
  // noise points can be display-hidden. Every label/instance write lands in a
  // single SegPatch so the whole run is one undo step — hiding is display-only
  // (autoHiddenRef) and therefore outside the undo history.
  const runAutoSegment = useCallback(
    async (params: AutoSegmentRunParams): Promise<AutoSegmentRunSummary | null> => {
      const labels = labelsRef.current;
      const instances = instancesRef.current;
      const posAttr = pointsRef.current?.geometry.attributes['position'];
      if (!labels || !instances || !posAttr || autoSegBusyRef.current) return null;
      autoSegBusyRef.current = true;
      try {
        // Positions are structured-cloned into the worker; the live geometry
        // buffer stays untouched.
        const result = await autoSegmentOffThread(posAttr.array as Float32Array, {
          voxelSize: params.voxelSize,
          minClusterPoints: params.minClusterPoints,
          excludeInvalid: params.excludeInvalid,
          removePlane: params.removePlane,
          planeDistance: params.planeDistance,
        });
        if (labelsRef.current !== labels) return null; // cloud replaced mid-run
        const count = labels.length;
        const clusterValue = resolvePaletteIndex(params.clusterClassId);
        const planeValue =
          params.planeAction === 'class' && params.planeClassId
            ? resolvePaletteIndex(params.planeClassId)
            : 0;
        // Fresh instance ids start above everything already painted.
        let maxInst = 0;
        for (let i = 0; i < count; i++) {
          if (instances[i] > maxInst) maxInst = instances[i];
        }
        // Uint16 headroom: clusters that would overflow stay unpainted (noise).
        const instanceCap = 65535 - maxInst;
        const appliedClusters = Math.min(result.clusterSizes.length, instanceCap);
        const before = Uint16Array.from(labels);
        const beforeInst = Uint16Array.from(instances);
        const hidden = new Uint8Array(count);
        let hiddenCount = 0;
        let clusterPoints = 0;
        let noiseCount = result.noiseCount;
        const {clusterIds, invalidMask, planeMask} = result;
        for (let i = 0; i < count; i++) {
          if (invalidMask?.[i]) {
            // excludeInvalid implies hiding — invalid points carry no geometry.
            hidden[i] = 1;
            hiddenCount++;
            continue;
          }
          if (planeMask?.[i]) {
            if (params.planeAction === 'class' && planeValue > 0) {
              labels[i] = planeValue;
              instances[i] = 0;
            } else if (params.planeAction === 'hide') {
              hidden[i] = 1;
              hiddenCount++;
            }
            continue;
          }
          const cluster = clusterIds[i];
          if (cluster > 0 && cluster <= appliedClusters) {
            labels[i] = clusterValue;
            instances[i] = maxInst + cluster;
            clusterPoints++;
          } else if (params.hideNoise && cluster === 0) {
            hidden[i] = 1;
            hiddenCount++;
          }
        }
        if (appliedClusters < result.clusterSizes.length) {
          for (let k = appliedClusters; k < result.clusterSizes.length; k++) {
            noiseCount += result.clusterSizes[k];
          }
        }
        // One undoable gesture over every changed label/instance.
        const changed: number[] = [];
        for (let i = 0; i < count; i++) {
          if (labels[i] !== before[i] || instances[i] !== beforeInst[i]) {
            changed.push(i);
          }
        }
        if (changed.length > 0) {
          const patch = {
            indices: Uint32Array.from(changed),
            prev: new Uint16Array(changed.length),
            next: new Uint16Array(changed.length),
            prevInstance: new Uint16Array(changed.length),
            nextInstance: new Uint16Array(changed.length),
          };
          for (let k = 0; k < changed.length; k++) {
            patch.prev[k] = before[changed[k]];
            patch.next[k] = labels[changed[k]];
            patch.prevInstance[k] = beforeInst[changed[k]];
            patch.nextInstance[k] = instances[changed[k]];
          }
          pushSegPatch(segHistoryRef.current, patch);
        }
        autoHiddenRef.current = hiddenCount > 0 ? hidden : null;
        repaintColors();
        updateVisibilityRef.current();
        ctxRef.current?.requestRedraw();
        segAppliedRef.current = true;
        if (changed.length > 0) {
          markSegChanged();
        }
        return {
          clusterCount: appliedClusters,
          clusterPoints,
          planeCount: result.planeCount,
          invalidCount: result.invalidCount,
          noiseCount,
          hiddenCount,
        };
      } finally {
        autoSegBusyRef.current = false;
      }
    },
    [resolvePaletteIndex, repaintColors]
  );
  runAutoSegRef.current = runAutoSegment;

  const clearAutoHidden = useCallback((): boolean => {
    if (!autoHiddenRef.current) return false;
    autoHiddenRef.current = null;
    updateVisibilityRef.current();
    ctxRef.current?.requestRedraw();
    return true;
  }, []);
  clearAutoHiddenRef.current = clearAutoHidden;

  // Generate per-point UVs from a projective texture registration (pixel↔point
  // pairs solved into a camera). Applies only when the cloud has no native UVs;
  // invalidates the sampled texture colors and repaints if the texture view is
  // showing. A cleared/insufficient registration drops the generated UVs.
  const textureRegistrationRef = useRef(textureRegistration);
  textureRegistrationRef.current = textureRegistration;
  const applyRegistrationUv = useCallback(() => {
    if (nativeUvRef.current) return; // the cloud's own UVs win
    const posAttr = pointsRef.current?.geometry.attributes['position'];
    const reg = textureRegistrationRef.current;
    if (posAttr && isRegistrationSolvable(reg)) {
      const camera = solveCameraMatrix(
        reg.points.map(p => p.world),
        reg.points.map(p => p.px)
      );
      uvRef.current = camera
        ? projectToUv(
            posAttr.array as Float32Array,
            camera,
            reg.imageWidth,
            reg.imageHeight
          )
        : null;
    } else {
      uvRef.current = null;
    }
    textureColorsRef.current = null;
    if (segViewRef.current === 'texture') {
      repaintColors();
      ctxRef.current?.requestRedraw();
    }
  }, [repaintColors]);
  const applyRegistrationUvRef = useRef(applyRegistrationUv);
  applyRegistrationUvRef.current = applyRegistrationUv;

  // Re-solve registration UVs when the correspondences change (or the cloud is
  // rebuilt via isReady). Native-UV clouds ignore it.
  useEffect(() => {
    applyRegistrationUv();
  }, [textureRegistration, isReady, applyRegistrationUv]);

  // Rebuild the world-space marker spheres for the registration correspondences.
  // Markers ignore depth (rendered over the cloud) and scale with the cloud so
  // they stay visible at any zoom. Runs only when the marker set changes.
  useEffect(() => {
    const group = markerGroupRef.current;
    if (!group) return;
    let cancelled = false;
    (async () => {
      const THREE = await import('three');
      if (cancelled || markerGroupRef.current !== group) return;
      while (group.children.length > 0) {
        const child = group.children[0] as import('three').Mesh;
        group.remove(child);
        child.geometry?.dispose();
        (child.material as import('three').Material | undefined)?.dispose();
      }
      const radius = cloudRadiusRef.current || 1;
      const base = radius * 0.012;
      for (const m of worldMarkers) {
        // Pending points get the reticle ("place me next") look; committed
        // correspondences render as solid dots.
        const marker = createPointMarker(THREE, {
          color: m.color,
          radius: base,
          variant: m.pending ? 'reticle' : 'dot',
        });
        marker.position.set(m.position[0], m.position[1], m.position[2]);
        group.add(marker);
      }
      ctxRef.current?.requestRedraw();
    })();
    return () => {
      cancelled = true;
    };
  }, [worldMarkers, isReady]);

  // Repaint stored segmentation when it first becomes available after the cloud
  // is built (annotations often resolve a tick after the buffer loads).
  // 시퀀스에서 프레임을 바꾸는 렌더는 새 프레임의 분할을 함께 준다. 그것은 그 프레임을 세울 때 칠하므로, 세운
  // 프레임과 같은 프레임의 분할일 때만 여기서 칠한다.
  const shownSequenceIndex = sequenceFrame?.index;
  useEffect(() => {
    if (!labelsRef.current || segAppliedRef.current) return;
    if (
      shownSequenceIndex !== undefined &&
      shownSequenceIndex !== mountedFrameRef.current
    ) {
      return;
    }
    applyStoredSegmentation();
  }, [segmentation, isReady, applyStoredSegmentation, shownSequenceIndex]);

  // Assign the active class (or erase) to the points inside the drawn region —
  // the core "draw a region, label the points" action. Surface scope reads the
  // GPU picking pass so only points actually visible on screen are touched;
  // through scope projects every point in the frustum (legacy behavior).
  //
  // `target` selects the view the polygon was drawn in: omitted → the main
  // perspective canvas; provided → an ortho (top/front/side) mini-view, with
  // its own camera, CSS size and picking pass. The projection math is identical
  // for both (Vector3 clip-space divide handles ortho too).
  const applyPolygonSelection = useCallback(
    async (
      polygon: number[][],
      target?: {
        camera: import('three').Camera;
        width: number;
        height: number;
        readPicking: (
          THREE: typeof import('three'),
          x: number,
          y: number,
          w: number,
          h: number
        ) => {
          buf: Uint8Array;
          rx: number;
          ryTop: number;
          rw: number;
          rh: number;
        } | null;
      }
    ) => {
      const ctx = ctxRef.current;
      const pts = pointsRef.current;
      const labels = labelsRef.current;
      if (!ctx || !pts || !labels) return;
      const cam = target?.camera ?? ctx.camera;
      const readPicking = target?.readPicking ?? readPickingRectRef.current;
      const mainRect = ctx.renderer.domElement.getBoundingClientRect();
      const w = target?.width ?? mainRect.width;
      const h = target?.height ?? mainRect.height;
      let value = 0;
      if (!segEraseRef.current) {
        const classId = activeClassIdRef.current;
        if (!classId) return;
        value = resolvePaletteIndex(classId);
      }
      const THREE = await import('three');
      const changed: number[] = [];
      const prevValues: number[] = [];
      const prevInstances: number[] = [];
      // Painting also stamps an instance id; erasing clears it. With no
      // instance actively selected, each region gesture becomes its own new
      // object (next unused id) instead of merging into a semantic-only mask.
      const instances = instancesRef.current;
      let instValue = 0;
      if (value !== 0) {
        instValue = activeSegInstanceRef.current ?? 0;
        if (instValue <= 0 && instances) {
          let maxInst = 0;
          for (let i = 0; i < instances.length; i++) {
            if (instances[i] > maxInst) maxInst = instances[i];
          }
          instValue = Math.min(maxInst + 1, 65535);
        }
      }
      const touch = (i: number) => {
        prevValues.push(labels[i]);
        prevInstances.push(instances ? instances[i] : 0);
        labels[i] = value;
        if (instances) instances[i] = instValue;
        changed.push(i);
      };
      const needsChange = (i: number) =>
        labels[i] !== value || (instances ? instances[i] !== instValue : false);
      // Hidden points are never painted or erased — that is what makes the
      // "label → hide → keep labeling what's behind" refinement loop work.
      const vis = visMaskRef.current;
      let surfaceDone = false;
      if (segScopeRef.current === 'surface') {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const [px, py] of polygon) {
          minX = Math.min(minX, px);
          minY = Math.min(minY, py);
          maxX = Math.max(maxX, px);
          maxY = Math.max(maxY, py);
        }
        const res = readPicking(THREE, minX, minY, maxX - minX + 1, maxY - minY + 1);
        if (res) {
          surfaceDone = true;
          const {buf, rx, ryTop, rw, rh} = res;
          const pos = pts.geometry.attributes['position'];
          const vec = new THREE.Vector3();
          // The picking buffer holds one index per pixel (the frontmost point),
          // so selecting those indices alone misses points sharing a pixel with
          // a nearer neighbor on the same surface. Turn the buffer into a
          // per-pixel view-space depth map instead, then accept every projected
          // point lying at (or just behind) that visible surface depth.
          const depthMap = new Float32Array(rw * rh).fill(Infinity);
          for (let px = 0; px < rw * rh; px++) {
            const idx = decodePickIndex(buf, px * 4);
            if (idx < 0 || idx >= labels.length) continue;
            vec.set(pos.getX(idx), pos.getY(idx), pos.getZ(idx));
            vec.applyMatrix4(cam.matrixWorldInverse);
            depthMap[px] = -vec.z;
          }
          const sceneRadius = pts.geometry.boundingSphere?.radius ?? 1;
          const view = new THREE.Vector3();
          const count = pos.count;
          for (let i = 0; i < count; i++) {
            if (vis && vis[i] === 0) continue;
            if (!needsChange(i)) continue;
            view.set(pos.getX(i), pos.getY(i), pos.getZ(i));
            view.applyMatrix4(cam.matrixWorldInverse);
            vec.copy(view).applyMatrix4(cam.projectionMatrix);
            if (vec.z < -1 || vec.z > 1) continue;
            const sx = (vec.x * 0.5 + 0.5) * w;
            const sy = (-vec.y * 0.5 + 0.5) * h;
            if (!pointInPolygon(sx, sy, polygon)) continue;
            const col = Math.floor(sx) - rx;
            const rowTop = Math.floor(sy) - ryTop;
            if (col < 0 || col >= rw || rowTop < 0 || rowTop >= rh) continue;
            // readPixels rows are bottom-up; map canvas (top-left) row back.
            const surf = depthMap[(rh - 1 - rowTop) * rw + col];
            if (!isNearSurfaceDepth(-view.z, surf, sceneRadius)) continue;
            touch(i);
          }
        }
      }
      if (!surfaceDone) {
        const pos = pts.geometry.attributes['position'];
        const count = pos.count;
        const vec = new THREE.Vector3();
        for (let i = 0; i < count; i++) {
          if (vis && vis[i] === 0) continue;
          vec.set(pos.getX(i), pos.getY(i), pos.getZ(i));
          vec.project(cam);
          if (vec.z < -1 || vec.z > 1) continue;
          const sx = (vec.x * 0.5 + 0.5) * w;
          const sy = (-vec.y * 0.5 + 0.5) * h;
          if (!pointInPolygon(sx, sy, polygon)) continue;
          if (!needsChange(i)) continue;
          touch(i);
        }
      }
      if (changed.length === 0) return;
      pushSegPatch(segHistoryRef.current, {
        indices: Uint32Array.from(changed),
        prev: Uint16Array.from(prevValues),
        next: new Uint16Array(changed.length).fill(value),
        prevInstance: Uint16Array.from(prevInstances),
        nextInstance: new Uint16Array(changed.length).fill(instValue),
      });
      repaintColors(changed);
      // Freshly painted points may fall under the active hide rule.
      updateVisibilityRef.current();
      ctx.requestRedraw();
      // Stored segmentation is now considered loaded, and there are unsaved edits.
      segAppliedRef.current = true;
      markSegChanged();
    },
    [repaintColors, resolvePaletteIndex]
  );

  // Draw the in-progress selection outline onto the 2D overlay canvas.
  const drawOverlay = useCallback(() => {
    const canvas = segOverlayRef.current;
    const dom = ctxRef.current?.renderer.domElement;
    if (!canvas || !dom) return;
    const rect = dom.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const g = canvas.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, w, h);
    const poly = segPolyRef.current;
    if (poly.length < 2) return;
    g.lineWidth = 1.5;
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.fillStyle = 'rgba(99,102,241,0.15)';
    g.beginPath();
    g.moveTo(poly[0][0], poly[0][1]);
    for (let i = 1; i < poly.length; i++) g.lineTo(poly[i][0], poly[i][1]);
    g.closePath();
    g.fill();
    g.stroke();
  }, []);

  // While segmenting or creating cuboids the left button draws, so free it
  // and orbit with the right button instead (matches the hint overlays'
  // POINT_CLOUD_RIGHT_ORBIT_SCENE_NAV).
  useEffect(() => {
    if (!isReady) return;
    const ctx = ctxRef.current;
    if (!ctx) return;
    let cancelled = false;
    const toolOwnsLeft = segMode !== 'off' || activeTool === 'cuboid';
    toolOwnsLeftRef.current = toolOwnsLeft;
    (async () => {
      const THREE = await import('three');
      if (cancelled || !ctxRef.current) return;
      const oc = ctx.controls as unknown as {
        mouseButtons: {
          LEFT: number | null;
          MIDDLE: number | null;
          RIGHT: number | null;
        };
      };
      oc.mouseButtons = toolOwnsLeft
        ? {LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE}
        : {
            LEFT: THREE.MOUSE.ROTATE,
            MIDDLE: THREE.MOUSE.PAN,
            RIGHT: null,
          };
    })();
    return () => {
      cancelled = true;
    };
  }, [isReady, segMode, activeTool]);

  // Zoom-range settings → OrbitControls limits. fitMainCamera consumes them on
  // (re)framing; this effect applies changes to an already-framed view.
  const zoomLimitsRef = useRef(zoomLimits);
  zoomLimitsRef.current = zoomLimits;
  useEffect(() => {
    if (!isReady) return;
    const ctx = ctxRef.current;
    if (!ctx) return;
    const z = zoomLimitDistances(
      mainFitDistance(cloudRadiusRef.current || 1),
      zoomLimits
    );
    ctx.controls.minDistance = z.minDistance;
    ctx.controls.maxDistance = z.maxDistance;
    ctx.controls.minZoom = z.minZoom;
    ctx.controls.maxZoom = z.maxZoom;
    ctx.controls.update();
    ctx.requestRedraw();
  }, [isReady, zoomLimits, cloudRadius]);

  // Status-bar zoom readout. Orbiting redraws continuously and every report
  // re-renders the editor, so only a changed (rounded) value is reported.
  const onZoomChangeRef = useRef(onZoomChange);
  onZoomChangeRef.current = onZoomChange;
  useEffect(() => {
    if (!isReady) return;
    let last = Number.NaN;
    const report = () => {
      const ctx = ctxRef.current;
      // Before a cloud lands there is no framing to measure against, and the
      // placeholder camera would report a meaningless percentage.
      if (!ctx || !cloudRadiusRef.current) return;
      const dist = ctx.camera.position.distanceTo(ctx.controls.target);
      const pct = Math.round(mainZoomPct(ctx.camera, dist, cloudRadiusRef.current));
      if (pct === last) return;
      last = pct;
      onZoomChangeRef.current?.(pct);
    };
    frameListenersRef.current.add(report);
    report();
    const listeners = frameListenersRef.current;
    return () => {
      listeners.delete(report);
    };
  }, [isReady]);

  // Recolor when the view toggles, class colors change, the up axis flips
  // (height coloring follows it), instance tinting is toggled, or the
  // highlighted instances change.
  useEffect(() => {
    repaintColors();
    ctxRef.current?.requestRedraw();
  }, [colorView, classes, upAxis, colorMode, highlightSegInstances, repaintColors]);

  // A new texture image invalidates the sampled per-point colors; the next
  // texture-view paint rebuilds them from the fresh bitmap.
  useEffect(() => {
    textureBitmapRef.current = textureBitmap ?? null;
    textureColorsRef.current = null;
    repaintColors();
    ctxRef.current?.requestRedraw();
  }, [textureBitmap, repaintColors]);

  // Re-orient the whole scene when the up axis changes: main camera up vector
  // (plus OrbitControls' internal up-quaternion so polar clamping follows),
  // then re-frame every view. Automatic detection (e.g. from PCD VIEWPOINT) is
  // deliberately not attempted — real-world files lie about it too often, so
  // the manual toggle persisted per dataset is the source of truth.
  useEffect(() => {
    if (!isReady) return;
    const ctx = ctxRef.current;
    if (!ctx) return;
    let cancelled = false;
    (async () => {
      const THREE = await import('three');
      if (cancelled || !ctxRef.current) return;
      const cam = ctxRef.current.camera;
      if (upAxis === 'z') {
        cam.up.set(0, 0, 1);
      } else {
        cam.up.set(0, 1, 0);
      }
      // OrbitControls captures object.up into private quaternions at
      // construction (three r183: _quat/_quatInverse); refresh them so
      // orbiting keeps the new pole instead of the stale Y axis.
      const oc = ctxRef.current.controls as unknown as {
        _quat?: import('three').Quaternion;
        _quatInverse?: import('three').Quaternion;
      };
      if (oc._quat && oc._quatInverse) {
        oc._quat.setFromUnitVectors(cam.up, new THREE.Vector3(0, 1, 0));
        oc._quatInverse.copy(oc._quat).invert();
      }
      // The grid plane follows the up axis, so re-lay it out before re-framing.
      rebuildGridRef.current();
      fitToView();
    })();
    return () => {
      cancelled = true;
    };
  }, [isReady, upAxis]);

  // Turning continuous rotation off restores the canonical up axis (and
  // OrbitControls' captured up-quaternion) so the up-locked orbit doesn't
  // inherit a flipped/tilted pole from free spinning — the next update levels
  // the horizon again. Which orbit the pointer handlers run is read live from
  // continuousRotationRef.
  useEffect(() => {
    if (!isReady) return;
    if (continuousRotation) return;
    let cancelled = false;
    (async () => {
      const THREE = await import('three');
      if (cancelled || !ctxRef.current) return;
      const cam = ctxRef.current.camera;
      if (upAxisRef.current === 'z') {
        cam.up.set(0, 0, 1);
      } else {
        cam.up.set(0, 1, 0);
      }
      const oc = ctxRef.current.controls as unknown as {
        _quat?: import('three').Quaternion;
        _quatInverse?: import('three').Quaternion;
      };
      if (oc._quat && oc._quatInverse) {
        oc._quat.setFromUnitVectors(cam.up, new THREE.Vector3(0, 1, 0));
        oc._quatInverse.copy(oc._quat).invert();
      }
      ctxRef.current.requestRedraw();
    })();
    return () => {
      cancelled = true;
    };
  }, [isReady, continuousRotation]);

  // Toggle the ground grid without rebuilding it (geometry is up-axis/cloud
  // driven, not visibility driven).
  useEffect(() => {
    if (!isReady) return;
    const g = gridGroupRef.current;
    if (!g) return;
    g.visible = showGrid;
    ctxRef.current?.requestRedraw();
  }, [isReady, showGrid]);

  // Live-update the grid line opacity without a geometry rebuild (the material
  // already has transparent=true from rebuildGrid, so only the value changes).
  useEffect(() => {
    if (!isReady) return;
    const g = gridGroupRef.current;
    if (!g) return;
    for (const child of g.children) {
      const mat = (
        child as unknown as {
          material?: import('three').Material | import('three').Material[];
        }
      ).material;
      if (!mat) continue;
      if (Array.isArray(mat)) mat.forEach(m => (m.opacity = gridOpacity));
      else mat.opacity = gridOpacity;
    }
    ctxRef.current?.requestRedraw();
  }, [isReady, gridOpacity]);

  // Height changes rebuild the grid at its new plane. Ground snapping reads
  // the same value through gridHeightRef, so the snap plane follows along.
  useEffect(() => {
    if (!isReady) return;
    rebuildGridRef.current();
    ctxRef.current?.requestRedraw();
  }, [isReady, gridHeight]);

  // Pointer drawing on the main canvas: left-drag traces the region, pointer-up
  // runs the selection. Bound once; reads live state through refs.
  useEffect(() => {
    if (!isReady) return;
    const ctx = ctxRef.current;
    if (!ctx) return;
    const dom = ctx.renderer.domElement;
    const at = (e: PointerEvent): [number, number] => {
      const rect = dom.getBoundingClientRect();
      return [e.clientX - rect.left, e.clientY - rect.top];
    };
    const onDown = (e: PointerEvent) => {
      if (segModeRef.current === 'off' || e.button !== 0) return;
      e.preventDefault();
      // Shift held at gesture start erases (clears labels) instead of painting.
      segEraseRef.current = e.shiftKey;
      ctx.controls.enabled = false;
      segDrawingRef.current = true;
      const xy = at(e);
      segStartRef.current = {x: xy[0], y: xy[1]};
      segPolyRef.current = [xy];
      try {
        dom.setPointerCapture(e.pointerId);
      } catch {
        // capture is best-effort
      }
      drawOverlay();
    };
    const onMove = (e: PointerEvent) => {
      if (!segDrawingRef.current) return;
      const [x, y] = at(e);
      const start = segStartRef.current;
      if (segModeRef.current === 'rect' && start) {
        segPolyRef.current = [
          [start.x, start.y],
          [x, start.y],
          [x, y],
          [start.x, y],
        ];
      } else {
        segPolyRef.current.push([x, y]);
      }
      drawOverlay();
    };
    const onUp = (e: PointerEvent) => {
      if (!segDrawingRef.current) return;
      segDrawingRef.current = false;
      try {
        dom.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      const poly = segPolyRef.current.slice();
      segPolyRef.current = [];
      drawOverlay();
      ctx.controls.enabled = true;
      if (poly.length >= 3) void applyPolygonSelection(poly);
    };
    dom.addEventListener('pointerdown', onDown);
    dom.addEventListener('pointermove', onMove);
    dom.addEventListener('pointerup', onUp);
    dom.addEventListener('pointercancel', onUp);
    return () => {
      dom.removeEventListener('pointerdown', onDown);
      dom.removeEventListener('pointermove', onMove);
      dom.removeEventListener('pointerup', onUp);
      dom.removeEventListener('pointercancel', onUp);
    };
  }, [isReady, drawOverlay, applyPolygonSelection]);

  // Initialize three.js scene once.
  useEffect(() => {
    if (!containerRef.current) return;
    const container = containerRef.current;
    let cancelled = false;
    // Unbinds the free-rotate pointer listeners registered inside the async
    // init below (the renderer's canvas outlives this closure otherwise).
    const rotateAbort = new AbortController();

    (async () => {
      const [THREE, {OrbitControls}] = await Promise.all([
        import('three'),
        import('three/addons/controls/OrbitControls.js'),
      ]);
      if (cancelled) return;
      threeRef.current = THREE;

      const width = container.clientWidth;
      const height = container.clientHeight;
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(backgroundColor);

      // Both main-view cameras exist for the scene's whole life; the projection
      // toggle swaps which one `camera` points at (every closure below reads
      // that binding, so they all follow the switch).
      const perspCamera = new THREE.PerspectiveCamera(
        PERSPECTIVE_FOV,
        width / height,
        0.01,
        10000
      );
      perspCamera.position.set(0, 0, 5);
      const mainOrthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.001, 10000);
      mainOrthoCamera.position.set(0, 0, 5);
      let camera: MainCamera = perspCamera;

      // preserveDrawingBuffer keeps the frame readable after render so
      // captureSnapshot() can copy it into a 2D canvas for the thumbnail.
      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        preserveDrawingBuffer: true,
      });
      renderer.setSize(width, height);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setClearColor(new THREE.Color(backgroundColor));
      container.appendChild(renderer.domElement);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.05;
      // ROTATE drags are integrated by the orbit pointer handlers below so
      // they can pivot on the clicked cloud point; OrbitControls keeps pan,
      // dolly and the modifier-drag pan fallback.
      controls.enableRotate = false;

      const cuboidGroup = new THREE.Group();
      scene.add(cuboidGroup);

      // Ground reference grid. Lives in the shared scene so the ortho mini-views
      // render it too; auto-sized to the cloud radius with lines snapped to a
      // "nice" cell step, oriented to the up axis, and sat on the cloud floor.
      const gridGroup = new THREE.Group();
      gridGroup.visible = showGridRef.current;
      scene.add(gridGroup);
      gridGroupRef.current = gridGroup;

      // Registration markers live in the shared scene (drawn over the cloud).
      const markerGroup = new THREE.Group();
      scene.add(markerGroup);
      markerGroupRef.current = markerGroup;
      scaledMarkerGroupsRef.current.add(markerGroup);
      const niceStep = (raw: number) => {
        const pow = Math.pow(10, Math.floor(Math.log10(raw)));
        const n = raw / pow;
        const mult = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
        return mult * pow;
      };
      const rebuildGrid = () => {
        clearGroup(gridGroup);
        const radius = cloudRadiusRef.current || 1;
        const center = cloudCenterRef.current;
        const box = cloudBoxRef.current;
        const isZ = upAxisRef.current === 'z';
        const span = radius * 2.5;
        const cell = niceStep(span / 20);
        const divisions = Math.max(2, Math.round(span / cell));
        const grid = new THREE.GridHelper(
          cell * divisions,
          divisions,
          0x64748b,
          0x334155
        );
        const dim = (m: import('three').Material) => {
          m.transparent = true;
          m.opacity = gridOpacityRef.current;
          m.depthWrite = false;
        };
        if (Array.isArray(grid.material)) grid.material.forEach(dim);
        else dim(grid.material);
        // Draw before the points so dense geometry occludes the grid behind it.
        grid.renderOrder = -1;
        // GridHelper lies in the XZ plane (normal +Y). For a Z-up cloud tip it
        // onto the XY plane (normal +Z) so it stays horizontal.
        // The user's grid-height setting overrides the auto placement (cloud
        // bottom face); this plane doubles as the ground for snapping.
        const height = gridHeightRef.current;
        if (isZ) {
          grid.rotation.x = Math.PI / 2;
          grid.position.set(
            center.x,
            center.y,
            height ?? (box ? box.min.z : center.z - radius)
          );
        } else {
          grid.position.set(
            center.x,
            height ?? (box ? box.min.y : center.y - radius),
            center.z
          );
        }
        gridGroup.add(grid);
      };
      rebuildGridRef.current = rebuildGrid;

      // Orthographic Top / Front / Side views share this scene; each draws into
      // its own small canvas docked on the left of the editor. Their cameras keep
      // a fixed viewing direction (rotation disabled) but allow pan + zoom.
      const orthoViews: OrthoView[] = [];
      const orthoDefs: Array<[OrthoAxis, HTMLDivElement | null]> = [
        ['top', topViewRef.current],
        ['front', frontViewRef.current],
        ['side', sideViewRef.current],
      ];
      // Fat lines are sized in screen pixels, so their `resolution` uniform has
      // to match the viewport being drawn into. Each ortho view has its own
      // renderer at its own size, hence the per-view update right before drawing.
      const renderOrthoView = (v: OrthoView) => {
        setLineResolution(
          dimMaterialsRef.current,
          v.container.clientWidth,
          v.container.clientHeight
        );
        setLineResolution(
          guideMaterialsRef.current,
          v.container.clientWidth,
          v.container.clientHeight
        );
        // Screen-fixed markers keep their pixel size in this view's frustum too.
        rescaleScreenMarkersRef.current(v.camera, v.container.clientHeight || 1);
        v.renderer.render(scene, v.camera);
      };
      const renderOrtho = () => {
        for (const v of orthoViews) renderOrthoView(v);
      };
      for (const [axis, el] of orthoDefs) {
        if (!el) continue;
        const orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.001, 10000);
        const orthoRenderer = new THREE.WebGLRenderer({antialias: true});
        orthoRenderer.setSize(el.clientWidth || 1, el.clientHeight || 1);
        orthoRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        orthoRenderer.setClearColor(new THREE.Color(backgroundColor));
        el.appendChild(orthoRenderer.domElement);
        const orthoControls = new OrbitControls(orthoCamera, orthoRenderer.domElement);
        orthoControls.enableRotate = false;
        orthoControls.enableDamping = false;
        orthoControls.screenSpacePanning = true;
        // Fixed direction: left-drag pans (moves the camera), wheel zooms (scale).
        orthoControls.mouseButtons = {
          LEFT: THREE.MOUSE.PAN,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.PAN,
        };
        orthoControls.touches = {
          ONE: THREE.TOUCH.PAN,
          TWO: THREE.TOUCH.DOLLY_PAN,
        };
        const view: OrthoView = {
          axis,
          renderer: orthoRenderer,
          camera: orthoCamera,
          container: el,
          controls: orthoControls,
        };
        // Ortho views are static unless the user pans/zooms them or the scene
        // changes, so render them on demand rather than every frame.
        orthoControls.addEventListener('change', () => {
          renderOrthoView(view);
        });
        orthoViews.push(view);
      }

      // On-demand rendering: frames are produced only while something changes
      // (controls interaction/damping, scene edits). Idle scenes cost zero GPU
      // work instead of a 60fps loop.
      let framePending = false;
      const frame = () => {
        framePending = false;
        if (!ctxRef.current) return;
        // update() returns true while the camera still moves (damping).
        const moving = controls.update();
        // Dimensions: size the fat lines for this viewport and turn the
        // plane-aligned text toward the camera so it never reads mirrored.
        if (dimMaterialsRef.current.length > 0) {
          setLineResolution(
            dimMaterialsRef.current,
            renderer.domElement.clientWidth,
            renderer.domElement.clientHeight
          );
        }
        if (guideMaterialsRef.current.length > 0) {
          setLineResolution(
            guideMaterialsRef.current,
            renderer.domElement.clientWidth,
            renderer.domElement.clientHeight
          );
        }
        if (dimFacingsRef.current.length > 0) {
          updateTextFacing(dimFacingsRef.current, camera.position);
        }
        if (labelFacingsRef.current.length > 0) {
          updateTextFacing(labelFacingsRef.current, camera.position);
        }
        // Screen-fixed markers (snap anchor): constant pixel size at any zoom.
        rescaleScreenMarkersRef.current(camera, renderer.domElement.clientHeight || 1);
        renderer.render(scene, camera);
        // Re-project the camera-tracking overlays against the (possibly) moved
        // camera. Runs only on rendered frames, so an idle scene is untouched.
        for (const cb of frameListenersRef.current) cb();
        if (moving) invalidate();
      };
      const invalidate = () => {
        if (framePending) return;
        framePending = true;
        const id = requestAnimationFrame(frame);
        if (ctxRef.current) ctxRef.current.animationId = id;
      };
      controls.addEventListener('change', invalidate);

      // Orbit drags: OrbitControls' own rotation always spins about `target`
      // and re-aims the camera at it, so it can't pivot on an arbitrary point
      // without the view jumping. Rotation is handled here instead: on
      // pointerdown the cloud point under the cursor is picked (GPU picking)
      // and the camera + orbit target rotate rigidly about it, so the clicked
      // point stays put on screen. With no point under the cursor the current
      // target is the pivot. Pan, zoom and modifier-drags stay on OrbitControls.
      //
      // Two orbits, chosen by the continuous-rotation toggle: free (trackball,
      // screen-axis quaternions, the up vector rolls over the pole so the spin
      // never stalls) or up-locked spherical (OrbitControls' pole clamp).
      // Holding X/Y/Z mid-drag swaps in a third: rotation locked to that world
      // axis (the matching feedback ring lights up). Each swap re-anchors the
      // gesture at the current pointer spot, keeping the pivot.
      //
      // The gesture is anchored at pointerdown: every move re-derives the
      // camera from the start snapshot and the TOTAL pixel delta, so dragging
      // back to the press point restores the exact starting view instead of
      // accumulating path-dependent spin.
      const freeDrag = new FreeOrbitDrag(THREE);
      const sphericalDrag = new SphericalOrbitDrag(THREE);
      const axisDrag = new AxisOrbitDrag(THREE);
      const orbitActive = () =>
        freeDrag.isActive || sphericalDrag.isActive || axisDrag.isActive;
      const endDrags = () => {
        freeDrag.end();
        sphericalDrag.end();
        axisDrag.end();
      };
      let rotatePointerId: number | null = null;
      let rotateStartX = 0;
      let rotateStartY = 0;
      let rotateLastX = 0;
      let rotateLastY = 0;
      // Fixed for the whole gesture: the pivot and its client-space spot.
      let gesturePivot: import('three').Vector3 | undefined;
      let pivotClientX = 0;
      let pivotClientY = 0;
      let lockAxis: OrbitLockAxis | null = null;
      let sweep: SweepTracker | null = null;
      // The pivot per the display setting; undefined means "the orbit target".
      const orbitPivotFor = (
        three: typeof THREE,
        e: PointerEvent,
        rect: DOMRect
      ): import('three').Vector3 | undefined => {
        switch (orbitPivotModeRef.current) {
          case 'origin':
            return new three.Vector3(0, 0, 0);
          case 'center': {
            const c = cloudCenterRef.current;
            return new three.Vector3(c.x, c.y, c.z);
          }
          case 'view':
            return (
              pickCloudPointAtRef.current(
                three,
                rect.width / 2,
                rect.height / 2,
                ORBIT_PIVOT_PICK_RADIUS
              ) ?? undefined
            );
          default:
            return (
              pickCloudPointAtRef.current(
                three,
                e.clientX - rect.left,
                e.clientY - rect.top,
                ORBIT_PIVOT_PICK_RADIUS
              ) ?? undefined
            );
        }
      };
      // Snapshot the camera at (x, y) as the gesture's new start. `pick`
      // chooses a fresh pivot (gesture start); re-anchors keep the current one.
      const anchorOrbit = (x: number, y: number, pick: PointerEvent | null) => {
        rotateStartX = x;
        rotateStartY = y;
        rotateLastX = x;
        rotateLastY = y;
        const rect = renderer.domElement.getBoundingClientRect();
        if (pick) {
          gesturePivot = orbitPivotFor(THREE, pick, rect);
          // Feedback overlay: the pivot's screen spot is fixed for the whole
          // gesture by construction, so project it once here. render()
          // refreshes the inverse matrix, but the camera may have moved since
          // (gizmo, damping tail) — recompute rather than read a stale pose.
          camera.updateMatrixWorld();
          camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
          const ndc = (gesturePivot ?? controls.target).clone().project(camera);
          pivotClientX = rect.left + ((ndc.x + 1) / 2) * rect.width;
          pivotClientY = rect.top + ((1 - ndc.y) / 2) * rect.height;
        }
        orbitFeedbackRef.current = {
          x: pivotClientX - rect.left,
          y: pivotClientY - rect.top,
          lockAxis,
        };
        invalidate();
        endDrags();
        if (lockAxis) {
          const [ax, ay, az] = ORBIT_LOCK_AXIS_VECTORS[lockAxis];
          sweep = new SweepTracker(pivotClientX, pivotClientY);
          axisDrag.begin(
            camera,
            controls.target,
            new THREE.Vector3(ax, ay, az),
            gesturePivot
          );
        } else if (continuousRotationRef.current) {
          freeDrag.begin(camera, controls.target, gesturePivot);
        } else {
          const isZ = upAxisRef.current === 'z';
          sphericalDrag.begin(
            camera,
            controls.target,
            new THREE.Vector3(0, isZ ? 0 : 1, isZ ? 1 : 0),
            gesturePivot
          );
        }
      };
      const endOrbit = () => {
        endDrags();
        lockAxis = null;
        sweep = null;
        if (orbitFeedbackRef.current) {
          orbitFeedbackRef.current = null;
          invalidate();
        }
      };
      // X/Y/Z held during the drag lock the orbit to that world axis. Captured
      // on window ahead of the page's shortcut dispatcher, which would otherwise
      // read the same letter as a tool hotkey mid-gesture.
      const onLockKeyDown = (e: KeyboardEvent) => {
        if (rotatePointerId === null || e.ctrlKey || e.metaKey || e.altKey) return;
        const key = e.key.toLowerCase();
        if (!isOrbitLockAxis(key)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.repeat || lockAxis === key) return;
        lockAxis = key;
        anchorOrbit(rotateLastX, rotateLastY, null);
      };
      const onLockKeyUp = (e: KeyboardEvent) => {
        if (rotatePointerId === null || lockAxis === null) return;
        if (e.key.toLowerCase() !== lockAxis) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        lockAxis = null;
        anchorOrbit(rotateLastX, rotateLastY, null);
      };
      const onLockBlur = () => {
        if (rotatePointerId === null || lockAxis === null) return;
        lockAxis = null;
        anchorOrbit(rotateLastX, rotateLastY, null);
      };
      const onOrbitDown = (e: PointerEvent) => {
        if (!controls.enabled) return;
        if (rotatePointerId !== null) {
          // A second finger joined: hand the gesture to OrbitControls'
          // two-pointer dolly/pan.
          rotatePointerId = null;
          endOrbit();
          return;
        }
        if (e.pointerType === 'touch') {
          // Single-finger touch draws the segmentation region while active.
          if (segModeRef.current !== 'off') return;
        } else {
          // Mirror the mouseButtons mapping: left rotates, except while a
          // tool draws with the left button (then the right one rotates).
          if (e.button !== (toolOwnsLeftRef.current ? 2 : 0)) return;
          // Modifier-drags pan through OrbitControls' MOUSE.ROTATE fallback.
          if (e.ctrlKey || e.metaKey || e.shiftKey) return;
        }
        rotatePointerId = e.pointerId;
        anchorOrbit(e.clientX, e.clientY, e);
      };
      const onOrbitMove = (e: PointerEvent) => {
        if (rotatePointerId !== e.pointerId) return;
        // Track but don't rotate while a gizmo drag has the controls disabled
        // (TransformControls swaps controls.enabled mid-gesture). Drop the
        // anchor so the view doesn't jump when the gesture resumes.
        if (!controls.enabled) {
          endOrbit();
          return;
        }
        if (!orbitActive()) {
          anchorOrbit(e.clientX, e.clientY, e);
          return;
        }
        rotateLastX = e.clientX;
        rotateLastY = e.clientY;
        const h = renderer.domElement.clientHeight || 1;
        const dx = e.clientX - rotateStartX;
        const dy = e.clientY - rotateStartY;
        const moved = axisDrag.isActive
          ? axisDrag.apply(
              camera,
              controls.target,
              dx,
              dy,
              sweep?.update(e.clientX, e.clientY) ?? 0,
              h
            )
          : (freeDrag.isActive ? freeDrag : sphericalDrag).apply(
              camera,
              controls.target,
              dx,
              dy,
              h
            );
        if (moved) {
          invalidate();
        }
      };
      const onOrbitUp = (e: PointerEvent) => {
        if (rotatePointerId === e.pointerId) {
          rotatePointerId = null;
          endOrbit();
        }
      };
      const rotateSignal = rotateAbort.signal;
      renderer.domElement.addEventListener('pointerdown', onOrbitDown, {
        signal: rotateSignal,
      });
      renderer.domElement.addEventListener('pointermove', onOrbitMove, {
        signal: rotateSignal,
      });
      renderer.domElement.addEventListener('pointerup', onOrbitUp, {
        signal: rotateSignal,
      });
      renderer.domElement.addEventListener('pointercancel', onOrbitUp, {
        signal: rotateSignal,
      });
      window.addEventListener('keydown', onLockKeyDown, {
        capture: true,
        signal: rotateSignal,
      });
      window.addEventListener('keyup', onLockKeyUp, {
        capture: true,
        signal: rotateSignal,
      });
      window.addEventListener('blur', onLockBlur, {signal: rotateSignal});

      const requestRedraw = () => {
        renderOrtho();
        invalidate();
      };

      // Swap the main view's projection, carrying the current framing across:
      // the new camera keeps the old view direction, up vector and target, and
      // is scaled so the cloud covers the same screen height as before.
      switchProjectionRef.current = (mode: ProjectionMode) => {
        const next: MainCamera =
          mode === 'orthographic' ? mainOrthoCamera : perspCamera;
        if (next === camera || !ctxRef.current) return;
        const prev = camera;
        const target = controls.target;
        const radius = cloudRadiusRef.current || 1;
        const aspect = mainAspect(ctxRef.current);
        const prevDist = prev.position.distanceTo(target) || 1;
        const height = viewHeightAt(prev, prevDist);
        const dir = new THREE.Vector3().subVectors(prev.position, target).normalize();
        // A camera sitting exactly on the target has no direction to keep.
        if (dir.lengthSq() < 0.5) dir.set(0, 0, 1);
        next.up.copy(prev.up);
        // TransformControls enables a per-view layer on the camera it renders
        // through; the new camera must see the same helpers.
        next.layers.mask = prev.layers.mask;
        applyClipping(next, radius);
        if (isOrthoCamera(next)) {
          applyOrthoFrustum(next, radius, aspect);
          next.zoom = Math.max(
            controls.minZoom,
            Math.min(controls.maxZoom, (next.top - next.bottom) / height)
          );
          next.position.copy(target).addScaledVector(dir, MAIN_ORTHO_DIST(radius));
        } else {
          next.aspect = aspect;
          const dist = height / (2 * Math.tan((next.fov * Math.PI) / 360));
          next.position
            .copy(target)
            .addScaledVector(
              dir,
              Math.max(controls.minDistance, Math.min(controls.maxDistance, dist))
            );
        }
        next.lookAt(target);
        next.updateProjectionMatrix();
        camera = next;
        ctxRef.current.camera = next;
        controls.object = next;
        controls.update();
        requestRedraw();
      };

      ctxRef.current = {
        renderer,
        scene,
        camera,
        controls,
        cuboidGroup,
        orthoViews,
        animationId: 0,
        requestRedraw,
      };
      setIsReady(true);
      invalidate();

      const resizeObserver = new ResizeObserver(() => {
        if (!ctxRef.current) return;
        const w = container.clientWidth;
        const h = container.clientHeight;
        const cam = ctxRef.current.camera;
        if (isOrthoCamera(cam)) {
          // Keep the vertical extent (and the user's zoom); only the horizontal
          // half-width follows the new aspect.
          applyOrthoFrustum(cam, cam.top, (w || 1) / (h || 1));
        } else {
          cam.aspect = w / h;
        }
        cam.updateProjectionMatrix();
        ctxRef.current.renderer.setSize(w, h);
        invalidate();
      });
      resizeObserver.observe(container);
      resizeObserverRef.current = resizeObserver;

      if (orthoViews.length > 0) {
        const orthoResizeObserver = new ResizeObserver(() => {
          if (!ctxRef.current) return;
          for (const v of ctxRef.current.orthoViews) {
            fitOrthoCamera(
              v,
              cloudCenterRef.current,
              cloudRadiusRef.current,
              upAxisRef.current
            );
          }
          renderOrtho();
        });
        for (const v of orthoViews) orthoResizeObserver.observe(v.container);
        orthoResizeObserverRef.current = orthoResizeObserver;
      }
    })();

    return () => {
      cancelled = true;
      rotateAbort.abort();
      resizeObserverRef.current?.disconnect();
      resizeObserverRef.current = null;
      orthoResizeObserverRef.current?.disconnect();
      orthoResizeObserverRef.current = null;
      if (gizmoAnimRef.current !== null) {
        cancelAnimationFrame(gizmoAnimRef.current);
        gizmoAnimRef.current = null;
      }
      const ctx = ctxRef.current;
      if (ctx) {
        cancelAnimationFrame(ctx.animationId);
        ctx.controls.dispose();
        // dispose() 는 WebGL 문맥을 놓지 않는다. 편집기를 닫았다 열기를 되풀이하면 문맥이 쌓여 브라우저 한도(16)를
        // 넘고 가장 오래된 문맥을 잃는다. 문맥을 먼저 버린다.
        ctx.renderer.forceContextLoss();
        ctx.renderer.dispose();
        ctx.renderer.domElement.remove();
        for (const v of ctx.orthoViews) {
          v.controls?.dispose();
          v.renderer.forceContextLoss();
          v.renderer.dispose();
          v.renderer.domElement.remove();
        }
        ctx.scene.traverse(obj => {
          const mesh = obj as unknown as {
            geometry?: {dispose(): void};
            material?: {dispose(): void} | Array<{dispose(): void}>;
          };
          mesh.geometry?.dispose?.();
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach(m => m.dispose?.());
          } else {
            mesh.material?.dispose?.();
          }
        });
        ctxRef.current = null;
      }
      disposePicking();
      pointsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backgroundColor]);

  /**
   * 읽어서 푼 클라우드로 점 객체와 버퍼(색 · 라벨 · 가시성, 높이 · 강도 범위, 경계)를 세워 장면에 넣는다. `fit` 이면
   * 카메라 · 직교 보기를 클라우드에 맞춘다. 불러오기 effect 가 부른다.
   */
  const installCloud = (
    THREE: typeof import('three'),
    ctx: SceneContext,
    cloud: {
      geometry: import('three').BufferGeometry;
      hasColors: boolean;
      intensity: Float32Array | null;
      classification: Int32Array | null;
      instanceIds: Int32Array | null;
      uv: Float32Array | null;
      fit: boolean;
      /** 시퀀스의 프레임 번호. 있으면 `onFrameMounted` 를 부른다. */
      frameIndex?: number;
    }
  ) => {
    const geometry = cloud.geometry;
    // 시퀀스의 같은 샘플에서 프레임을 바꾸면, 떠나는 프레임에서 바꾼 분할을 버퍼를 갈기 전에 내보낸다.
    const leaving = mountedFrameRef.current;
    if (
      !cloud.fit &&
      cloud.frameIndex !== undefined &&
      leaving !== null &&
      leaving !== cloud.frameIndex &&
      segDirtyRef.current
    ) {
      onFrameLeaveRef.current?.(leaving, exportSegRef.current());
    }
    mountedFrameRef.current = cloud.frameIndex ?? null;
    segDirtyRef.current = false;
    // Set up per-point segmentation buffers. Keep the source colors so the RGB
    // view can be restored and unlabeled points dimmed under labels, then paint
    // into a managed color attribute that segmentation drives.
    const count = geometry.attributes['position'].count;
    const existingColor = geometry.attributes['color'] as
      import('three').BufferAttribute | undefined;
    const original = new Float32Array(count * 3);
    if (existingColor) {
      const src = existingColor.array as ArrayLike<number>;
      const len = Math.min(original.length, src.length);
      for (let i = 0; i < len; i++) original[i] = src[i];
    } else {
      original.fill(1);
    }
    originalColorsRef.current = original;
    const colorAttr = new THREE.BufferAttribute(new Float32Array(original), 3);
    geometry.setAttribute('color', colorAttr);
    colorAttrRef.current = colorAttr;
    labelsRef.current = new Uint16Array(count);
    instancesRef.current = new Uint16Array(count);
    paletteRef.current = [];
    segHistoryRef.current = createSegHistory();
    autoHiddenRef.current = null;
    const hasNativeUv = !!cloud.uv && cloud.uv.length === count * 2;
    nativeUvRef.current = hasNativeUv;
    uvRef.current = hasNativeUv ? cloud.uv : null;
    textureColorsRef.current = null;
    // New cloud: stored segmentation for this sample hasn't been painted yet.
    segAppliedRef.current = false;

    // Per-point visibility attribute driving a fragment discard (see below).
    const visArray = new Float32Array(count);
    visArray.fill(1);
    const visAttr = new THREE.BufferAttribute(visArray, 1);
    geometry.setAttribute('visibility', visAttr);
    visAttrRef.current = visAttr;
    visMaskRef.current = new Uint8Array(count).fill(1);

    // Scalar-field ranges for the height/intensity colormaps, one pass.
    intensityRef.current =
      cloud.intensity && cloud.intensity.length === count ? cloud.intensity : null;
    {
      const posArr = geometry.attributes['position'].array as Float32Array;
      const ranges = {
        minY: Infinity,
        maxY: -Infinity,
        minZ: Infinity,
        maxZ: -Infinity,
        minI: Infinity,
        maxI: -Infinity,
      };
      for (let i = 0; i < count; i++) {
        const y = posArr[i * 3 + 1];
        const z = posArr[i * 3 + 2];
        if (y < ranges.minY) ranges.minY = y;
        if (y > ranges.maxY) ranges.maxY = y;
        if (z < ranges.minZ) ranges.minZ = z;
        if (z > ranges.maxZ) ranges.maxZ = z;
      }
      const intArr = intensityRef.current;
      if (intArr) {
        for (let i = 0; i < intArr.length; i++) {
          const v = intArr[i];
          if (v < ranges.minI) ranges.minI = v;
          if (v > ranges.maxI) ranges.maxI = v;
        }
      } else {
        ranges.minI = 0;
        ranges.maxI = 1;
      }
      scalarRangesRef.current = ranges;
    }

    // Screen-space point size: with sizeAttenuation, world-unit sizes become
    // sub-pixel (invisible) on large clouds whose bounding radius is big.
    const material = new THREE.PointsMaterial({
      size: pointSize,
      vertexColors: true,
      sizeAttenuation: false,
    });
    // Discard hidden points in the shader. Anchored on `void main() {` (not
    // shader chunk names) so it survives chunk renames across three upgrades
    // (r183 at the time of writing).
    material.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader.replace(
        'void main() {',
        'attribute float visibility;\nvarying float vVisibility;\nvoid main() {\n\tvVisibility = visibility;'
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        'void main() {',
        'varying float vVisibility;\nvoid main() {\n\tif (vVisibility < 0.5) discard;'
      );
    };
    material.customProgramCacheKey = () => 'cvp-point-visibility';
    const points = new THREE.Points(geometry, material);
    ctx.scene.add(points);
    pointsRef.current = points;

    geometry.computeBoundingSphere();
    // 중심 · 반지름은 확대율 표시 · 확대 한도 · 표식 크기의 기준이다. 시퀀스는 첫 프레임의 값을 지킨다(프레임을
    // 넘길 때 카메라가 그대로인데 확대율이 바뀌지 않게).
    if (cloud.fit) {
      const sphere = geometry.boundingSphere!;
      const radius = sphere.radius || 1;
      const center = sphere.center;
      cloudCenterRef.current = {x: center.x, y: center.y, z: center.z};
      cloudRadiusRef.current = radius;
      setCloudRadius(radius);
    }
    geometry.computeBoundingBox();
    const bbox = geometry.boundingBox;
    cloudBoxRef.current = bbox
      ? {
          min: {x: bbox.min.x, y: bbox.min.y, z: bbox.min.z},
          max: {x: bbox.max.x, y: bbox.max.y, z: bbox.max.z},
        }
      : null;
    // 시퀀스는 프레임마다 경계가 조금씩 달라 그리드가 흔들린다. 첫 프레임에서만 세운다.
    if (cloud.fit) rebuildGridRef.current();

    if (cloud.fit) {
      const radius = cloudRadiusRef.current;
      fitMainCamera(
        ctx.camera,
        ctx.controls,
        cloudCenterRef.current,
        radius,
        upAxisRef.current,
        mainAspect(ctx),
        zoomLimitDistances(mainFitDistance(radius), zoomLimitsRef.current)
      );
      for (const v of ctx.orthoViews) {
        fitOrthoCamera(v, cloudCenterRef.current, radius, upAxisRef.current);
      }
    }
    ctx.requestRedraw();

    // Initial paint honors the active color view (e.g. height) and any
    // visibility rules carried over from the previous sample.
    repaintColorsRef.current();
    updateVisibilityRef.current();
    // Paint any segmentation already loaded for this sample.
    applyStoredSegmentationRef.current();

    classificationRef.current =
      cloud.classification && cloud.classification.length === count
        ? cloud.classification
        : null;
    instanceFileRef.current =
      cloud.instanceIds && cloud.instanceIds.length === count
        ? cloud.instanceIds
        : null;

    const info: PointCloudInfo = {
      pointCount: count,
      hasColors: cloud.hasColors,
      hasIntensity: !!intensityRef.current,
      hasClassification: !!classificationRef.current,
      hasUv: !!uvRef.current,
      boundingRadius: geometry.boundingSphere?.radius || 1,
    };
    if (cloud.fit) onCloudLoadedRef.current?.(info);
    if (cloud.frameIndex !== undefined)
      onFrameMountedRef.current?.(cloud.frameIndex, info);

    // Generate registration UVs for a UV-less cloud once positions exist.
    applyRegistrationUvRef.current();
  };
  const installCloudRef = useRef(installCloud);
  installCloudRef.current = installCloud;

  // Load PCD/PLY into the scene whenever data/fileName change.
  const hasSequenceFrame = sequenceFrame !== null;
  useEffect(() => {
    if (!isReady) return;
    if (!data || !fileName) {
      // 시퀀스는 아래 effect 가 프레임을 세운다.
      if (hasSequenceFrame) return;
      // Switched to streaming LOD (or cleared): drop the loaded cloud so it
      // doesn't keep rendering behind the octree nodes.
      if (pointsRef.current && ctxRef.current) {
        disposePicking();
        pointsRef.current.geometry.dispose();
        const mat = pointsRef.current.material;
        if (Array.isArray(mat)) mat.forEach(m => m.dispose());
        else mat.dispose();
        ctxRef.current.scene.remove(pointsRef.current);
        pointsRef.current = null;
        ctxRef.current.requestRedraw();
      }
      return;
    }
    const ext = getExtension(fileName);
    // 'zip' = a Pointcept bundle (coord/color/segment/instance .npy).
    const SUPPORTED = [
      'pcd',
      'ply',
      'las',
      'laz',
      'txt',
      'csv',
      'xyz',
      'slk',
      'npy',
      'zip',
    ];
    if (!SUPPORTED.includes(ext)) {
      const msg = `Unsupported format: .${ext}. Supported: ${SUPPORTED.map(e => `.${e}`).join(', ')}.`;
      setError(msg);
      return;
    }
    let cancelled = false;
    setLoadStage('parsing');
    setError(null);

    // Yield a frame so the loading-stage label can paint before a synchronous,
    // potentially long-running parse/build blocks the main thread.
    const nextFrame = () =>
      new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

    (async () => {
      const THREE = await import('three');
      if (cancelled || !ctxRef.current) return;
      const ctx = ctxRef.current;

      if (pointsRef.current) {
        // The picking pass shares this geometry — drop it before disposal.
        disposePicking();
        pointsRef.current.geometry.dispose();
        const mat = pointsRef.current.material;
        if (Array.isArray(mat)) mat.forEach(m => m.dispose());
        else mat.dispose();
        ctx.scene.remove(pointsRef.current);
        pointsRef.current = null;
      }

      await nextFrame();
      if (cancelled || !ctxRef.current) return;

      // All formats (PLY/PCD/ASCII/.npy/Pointcept zip) go through the shared
      // loader, which the dataset exporter reuses so both parse identically.
      let geometry: import('three').BufferGeometry;
      // try 가 모두 채우고, 실패하면 catch 가 돌아간다. 초깃값을 두지 않는다.
      let cloudIntensity: Float32Array | null;
      let cloudClassification: Int32Array | null;
      let cloudInstanceIds: Int32Array | null;
      let cloudUv: Float32Array | null;
      let cloudHasColors = false;
      try {
        const parsed = await parsePointCloudOffThread(data, fileName);
        if (cancelled || !ctxRef.current) return;
        cloudUv = parsed.uv ?? null;
        geometry = new THREE.BufferGeometry();
        geometry.setAttribute(
          'position',
          new THREE.BufferAttribute(parsed.positions, 3)
        );
        if (parsed.colors) {
          geometry.setAttribute('color', new THREE.BufferAttribute(parsed.colors, 3));
          cloudHasColors = true;
        }
        cloudIntensity = parsed.intensity ?? null;
        cloudClassification = parsed.classification ?? null;
        cloudInstanceIds = parsed.instanceIds ?? null;
      } catch (err) {
        if (!cancelled) setError(errorText(err));
        return;
      }

      setLoadStage('building');
      await nextFrame();
      if (cancelled || !ctxRef.current) return;

      installCloudRef.current(THREE, ctx, {
        geometry,
        hasColors: cloudHasColors,
        intensity: cloudIntensity,
        classification: cloudClassification,
        instanceIds: cloudInstanceIds,
        uv: cloudUv,
        fit: true,
      });

      setLoadStage(null);
    })().catch((e: Error) => {
      if (cancelled) return;
      setLoadStage(null);
      setError(e.message);
    });

    return () => {
      cancelled = true;
    };
  }, [isReady, data, fileName, pointSize, disposePicking, errorText, hasSequenceFrame]);

  // 시퀀스의 프레임 바꾸기. 새 점 객체를 세우기 직전에 옛 것을 내린다(같은 틱이라 빈 화면이 그려지지 않는다).
  const sequenceFittedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isReady || !sequenceFrame) return;
    let cancelled = false;
    (async () => {
      const THREE = await import('three');
      if (cancelled || !ctxRef.current) return;
      const ctx = ctxRef.current;
      const {cloud, index, key} = sequenceFrame;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(cloud.positions, 3));
      if (cloud.colors) {
        geometry.setAttribute('color', new THREE.BufferAttribute(cloud.colors, 3));
      }
      if (pointsRef.current) {
        disposePicking();
        pointsRef.current.geometry.dispose();
        const mat = pointsRef.current.material;
        if (Array.isArray(mat)) mat.forEach(m => m.dispose());
        else mat.dispose();
        ctx.scene.remove(pointsRef.current);
        pointsRef.current = null;
      }
      const fit = sequenceFittedKeyRef.current !== key;
      sequenceFittedKeyRef.current = key;
      setError(null);
      installCloudRef.current(THREE, ctx, {
        geometry,
        hasColors: !!cloud.colors,
        intensity: cloud.intensity ?? null,
        classification: cloud.classification ?? null,
        instanceIds: cloud.instanceIds ?? null,
        uv: cloud.uv ?? null,
        fit,
        frameIndex: index,
      });
    })().catch((e: Error) => {
      if (!cancelled) setError(e.message);
    });
    return () => {
      cancelled = true;
    };
  }, [isReady, sequenceFrame, pointSize, disposePicking]);

  // Streaming-LOD path: when the page hands an octreeSource (CVPO derivative)
  // instead of raw data, open it with two Range reads and render camera-driven
  // node Points — no full download, no full-cloud memory. View-only: the seg/
  // picking/colormap machinery stays on the full-load path.
  useEffect(() => {
    if (!isReady || !octreeSource || data) {
      return;
    }
    let cancelled = false;
    let detach: (() => void) | null = null;
    setLoadStage('parsing');
    setError(null);
    (async () => {
      const [THREE, {CvpoLodRuntime}] = await Promise.all([
        import('three'),
        import('@/lib/point-cloud-lod-runtime'),
      ]);
      if (cancelled || !ctxRef.current) return;
      const ctx = ctxRef.current;
      const read = async (offset: number, length: number) =>
        (
          await fetchRange(
            octreeSource.url,
            {offset, length},
            {
              headers: octreeSource.headers,
            }
          )
        ).data;
      const runtime = await CvpoLodRuntime.open(THREE, read, {
        colorAxis: upAxisRef.current,
        colorView: toLodColorView(segViewRef.current),
        onChange: () => ctxRef.current?.requestRedraw(),
        onStats: stats => {
          if (!cancelled) setLodStats(stats);
        },
      });
      if (cancelled || !ctxRef.current) {
        runtime.dispose();
        return;
      }
      lodRuntimeRef.current = runtime;
      ctx.scene.add(runtime.group);

      // Frame in world (original-file) coordinates — the runtime's group is
      // translated so LOD points land where the full-load cloud and stored
      // annotations live.
      const b = runtime.worldBounds();
      const center = {
        x: (b.min[0] + b.max[0]) / 2,
        y: (b.min[1] + b.max[1]) / 2,
        z: (b.min[2] + b.max[2]) / 2,
      };
      const radius =
        Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) / 2 ||
        1;
      cloudCenterRef.current = center;
      cloudRadiusRef.current = radius;
      setCloudRadius(radius);
      cloudBoxRef.current = {
        min: {x: b.min[0], y: b.min[1], z: b.min[2]},
        max: {x: b.max[0], y: b.max[1], z: b.max[2]},
      };
      rebuildGridRef.current();
      fitMainCamera(
        ctx.camera,
        ctx.controls,
        center,
        radius,
        upAxisRef.current,
        mainAspect(ctx),
        zoomLimitDistances(mainFitDistance(radius), zoomLimitsRef.current)
      );
      for (const v of ctx.orthoViews) {
        fitOrthoCamera(v, center, radius, upAxisRef.current);
      }
      setLoadStage(null);
      onCloudLoadedRef.current?.({
        pointCount: runtime.header.pointCount,
        hasColors: runtime.header.dimensions.rgb,
        hasIntensity: runtime.header.dimensions.intensity,
        hasClassification: runtime.header.dimensions.classification,
        hasUv: false,
        boundingRadius: radius,
      });

      // Reselect per rendered frame; the runtime's camera-motion threshold
      // makes unchanged frames free, so this rides the on-demand loop.
      const listener = () => {
        const c = ctxRef.current;
        if (!c) return;
        runtime.update(c.camera, c.renderer.domElement.clientHeight || 1);
      };
      frameListenersRef.current.add(listener);
      detach = () => frameListenersRef.current.delete(listener);
      runtime.update(ctx.camera, ctx.renderer.domElement.clientHeight || 1, true);
      ctx.requestRedraw();
    })().catch((e: Error) => {
      if (cancelled) return;
      setLoadStage(null);
      setError(e.message);
    });

    return () => {
      cancelled = true;
      detach?.();
      if (lodRuntimeRef.current) {
        ctxRef.current?.scene.remove(lodRuntimeRef.current.group);
        lodRuntimeRef.current.dispose();
        lodRuntimeRef.current = null;
      }
      setLodStats(null);
    };
  }, [isReady, octreeSource, data]);

  // Mirror the drawn point count to the editor (octree panel readout). Every
  // report re-renders the editor, so it goes out as a bare number: stats that
  // leave the count unchanged (node loads in flight, a still camera) are free.
  const lodShownPoints = lodStats ? lodStats.shownPoints : null;
  const onLodShownPointsChangeRef = useRef(onLodShownPointsChange);
  onLodShownPointsChangeRef.current = onLodShownPointsChange;
  useEffect(() => {
    onLodShownPointsChangeRef.current?.(lodShownPoints);
  }, [lodShownPoints]);

  // Point-size changes reach LOD nodes without reopening the octree.
  useEffect(() => {
    lodRuntimeRef.current?.setPointSize(pointSize);
  }, [pointSize]);

  // Color-view changes repaint loaded LOD nodes without reopening the octree.
  useEffect(() => {
    lodRuntimeRef.current?.setColorView(toLodColorView(colorView));
  }, [colorView]);

  // Maintain cuboid wireframes for each annotation with geometryType = 'cuboid'.
  // Each cuboid is a named group holding (a) wireframe edges and (b) a face mesh
  // spanning the whole box, so clicking any face — not just a hairline edge —
  // selects it. The selected box brightens its edges toward white (linewidth is
  // ignored by WebGL, so colour carries the emphasis instead).
  useEffect(() => {
    if (!isReady) return;
    const ctx = ctxRef.current;
    if (!ctx) return;
    let cancelled = false;
    (async () => {
      const THREE = await import('three');
      if (cancelled || !ctxRef.current) return;

      const disposeTree = (root: import('three').Object3D) => {
        root.traverse(obj => {
          const mesh = obj as unknown as {
            geometry?: {dispose(): void};
            material?: {dispose(): void};
          };
          mesh.geometry?.dispose?.();
          mesh.material?.dispose?.();
        });
      };
      while (ctx.cuboidGroup.children.length > 0) {
        const child = ctx.cuboidGroup.children[0];
        ctx.cuboidGroup.remove(child);
        disposeTree(child);
      }

      for (const ann of annotations) {
        if (ann.geometryType !== 'cuboid' || ann.isHidden) continue;
        const g = ann.geometry as CuboidGeometry;
        const [w, h, d] = g.dimensions;
        const isSelected = selectedIds.includes(ann.id);
        const baseColor = new THREE.Color(
          annotationColor(ann.id, ann.classId, classes, colorMode)
        );

        // The gizmo and pick logic key off this group; its name is the ann id.
        const group = new THREE.Group();
        group.name = ann.id;
        group.position.set(...g.position);
        group.rotation.set(...g.rotation);

        // Shared by the edges source and the pick mesh; disposed via disposeTree.
        const boxGeo = new THREE.BoxGeometry(w, h, d);

        const edges = new THREE.EdgesGeometry(boxGeo);
        const edgeColor = isSelected
          ? baseColor.clone().lerp(new THREE.Color(0xffffff), 0.6)
          : baseColor.clone();
        // 시퀀스의 보간한 가상 객체는 점선이다(고치면 그 프레임의 키프레임이 된다).
        const dash = Math.max(w, h, d) * 0.08;
        const line = new THREE.LineSegments(
          edges,
          isVirtualId(ann.id)
            ? new THREE.LineDashedMaterial({
                color: edgeColor,
                dashSize: dash,
                gapSize: dash * 0.6,
              })
            : new THREE.LineBasicMaterial({color: edgeColor})
        );
        if (isVirtualId(ann.id)) line.computeLineDistances();
        group.add(line);

        // The fill doubles as the face-level pick target, so it stays in the
        // scene even at opacity 0 (outline mode) — raycasts ignore opacity.
        const pickMesh = new THREE.Mesh(
          boxGeo,
          new THREE.MeshBasicMaterial({
            color: baseColor,
            transparent: true,
            opacity: fillMode === 'outline' ? 0 : objectOpacity,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        pickMesh.name = ann.id;
        group.add(pickMesh);

        ctx.cuboidGroup.add(group);
      }
      ctx.requestRedraw();
    })();
    return () => {
      cancelled = true;
    };
  }, [isReady, annotations, classes, selectedIds, objectOpacity, fillMode, colorMode]);

  // 시퀀스: 고른 트랙의 키프레임 경로(점선 + 키프레임 점). 트랙이 바뀌거나 키프레임이 움직이면 다시 그린다.
  const trackPathGroupRef = useRef<import('three').Group | null>(null);
  useEffect(() => {
    if (!isReady) return;
    const ctx = ctxRef.current;
    if (!ctx) return;
    let cancelled = false;
    (async () => {
      const THREE = await import('three');
      if (cancelled || !ctxRef.current) return;
      let group = trackPathGroupRef.current;
      if (!group) {
        group = new THREE.Group();
        group.name = 'track-path';
        trackPathGroupRef.current = group;
        scaledMarkerGroupsRef.current.add(group);
        ctx.scene.add(group);
      }
      clearGroup(group);
      if (trackPath && trackPath.points.length >= 2) {
        const color = new THREE.Color(trackPath.color);
        const dash = Math.max(0.05, cloudRadius * 0.01);
        const geo = new THREE.BufferGeometry().setFromPoints(
          trackPath.points.map(([x, y, z]) => new THREE.Vector3(x, y, z))
        );
        const line = new THREE.Line(
          geo,
          new THREE.LineDashedMaterial({
            color,
            dashSize: dash,
            gapSize: dash,
            transparent: true,
            opacity: 0.8,
          })
        );
        line.computeLineDistances();
        group.add(line);
        const r = Math.max(0.02, cloudRadius * 0.008);
        for (const [x, y, z] of trackPath.points) {
          const m = createPointMarker(THREE, {
            color: color.getHex(),
            radius: r,
            variant: 'dot',
          });
          m.position.set(x, y, z);
          group.add(m);
        }
      }
      ctx.requestRedraw();
    })();
    return () => {
      cancelled = true;
    };
  }, [isReady, trackPath, cloudRadius]);

  // TransformControls gizmos for the sole selected cuboid — one per viewport.
  // A single instance only raycasts through its own camera, so the main-view
  // gizmo used to render inside the ortho mini-views (shared scene) while
  // ignoring their clicks. Every view now gets its own instance, and three.js
  // layers keep each helper visible to its own camera alone. Swaps the view's
  // OrbitControls off while dragging to avoid camera jumps; flushes updates
  // on drag end.
  useEffect(() => {
    if (!isReady) return;
    const ctx = ctxRef.current;
    if (!ctx) return;
    if (selectedIds.length !== 1 || !onUpdateCuboid) return;
    const selId = selectedIds[0];

    let cancelled = false;
    let cleanup = () => {};
    (async () => {
      const [THREE, {TransformControls}] = await Promise.all([
        import('three'),
        import('three/addons/controls/TransformControls.js'),
      ]);
      if (cancelled || !ctxRef.current) return;
      // Resolve the target only AFTER yielding a frame: the wireframe effect
      // rebuilds every cuboid group in its own async continuation, so a
      // synchronous lookup would grab the OLD group that is about to be
      // detached from the scene — the gizmo would then drag an invisible
      // ghost while the visible box stays put. Waiting one frame guarantees
      // the rebuild has landed (and the new group has a rendered matrixWorld).
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      if (cancelled || !ctxRef.current) return;
      const target = ctxRef.current.cuboidGroup.children.find(
        o => (o as unknown as {name: string}).name === selId
      ) as import('three').Object3D | undefined;
      if (!target) return;

      interface GizmoInstance {
        controls: InstanceType<typeof TransformControls>;
        helper: import('three').Object3D;
        view: OrthoView | null;
      }
      const instances: GizmoInstance[] = [];
      // Scene content lives on layer 0; layers 1..4 isolate each viewport's
      // helper so the other cameras don't render it.
      const makeInstance = (
        camera: import('three').Camera,
        dom: HTMLElement,
        layer: number,
        view: OrthoView | null
      ) => {
        if (!ctxRef.current) return;
        const controls = new TransformControls(camera, dom);
        controls.setMode(transformMode);
        // Restyle before the first render so three caches OUR colors/opacities
        // as the "unhovered" state. Mini-views get a smaller gizmo: the helper
        // is sized against the viewport frustum, so the stock size eats the
        // whole ortho panel.
        applyGizmoStyle(THREE, controls, {size: view ? 0.72 : 0.9});
        controls.attach(target);
        // The (module-shared) raycaster defaults to layer 0 only; the helpers
        // live on per-view layers, so widen it or nothing is pickable.
        controls.getRaycaster().layers.enableAll();
        const helper = controls.getHelper();
        helper.traverse(o => o.layers.set(layer));
        camera.layers.enable(layer);
        ctxRef.current.scene.add(helper);
        instances.push({controls, helper, view});
      };
      makeInstance(ctxRef.current.camera, ctxRef.current.renderer.domElement, 1, null);
      ctxRef.current.orthoViews.forEach((view, i) => {
        makeInstance(view.camera, view.renderer.domElement, 2 + i, view);
      });

      // Rotation defaults to yaw-only (the up-axis ring) — free 3-axis
      // rotation is almost never what box labeling wants. Holding Alt
      // temporarily unlocks all three rings; the rotationAxisLock prop
      // (toolbar toggle) turns the lock off persistently.
      const applyAxisLock = (altUnlocked: boolean) => {
        const unlocked = altUnlocked || !rotationAxisLock;
        for (const {controls} of instances) {
          if (transformMode !== 'rotate' || unlocked) {
            controls.showX = true;
            controls.showY = true;
            controls.showZ = true;
          } else {
            const isZ = upAxisRef.current === 'z';
            controls.showX = false;
            controls.showY = !isZ;
            controls.showZ = isZ;
          }
        }
        ctxRef.current?.requestRedraw();
      };
      applyAxisLock(false);
      const onAltDown = (e: KeyboardEvent) => {
        if (e.key === 'Alt') applyAxisLock(true);
      };
      const onAltUp = (e: KeyboardEvent) => {
        if (e.key === 'Alt') applyAxisLock(false);
      };
      window.addEventListener('keydown', onAltDown);
      window.addEventListener('keyup', onAltUp);

      const annotation = annotations.find(a => a.id === selId);
      const dims = (annotation?.geometry as CuboidGeometry | undefined)?.dimensions ?? [
        1, 1, 1,
      ];
      target.scale.set(1, 1, 1);

      const onObjectChange = () => {
        ctxRef.current?.requestRedraw();
      };
      const onMouseUp = () => {
        const geometry: CuboidGeometry = {
          position: [target.position.x, target.position.y, target.position.z],
          dimensions: [
            Math.max(0.01, dims[0] * target.scale.x),
            Math.max(0.01, dims[1] * target.scale.y),
            Math.max(0.01, dims[2] * target.scale.z),
          ],
          rotation: [target.rotation.x, target.rotation.y, target.rotation.z],
        };
        onUpdateCuboid(selId, geometry);
      };

      const unbinds: Array<() => void> = [];
      for (const inst of instances) {
        const orbit = inst.view ? inst.view.controls : ctxRef.current.controls;
        const onDraggingChanged = (event: {value: unknown}) => {
          if (orbit) orbit.enabled = event.value !== true;
          // A finished gizmo gesture emits a trailing click; swallow it so
          // that viewport's click-select can't clear the selection mid-edit.
          if (event.value !== true) {
            if (inst.view) orthoGizmoClickGuardRef.current = true;
            else suppressNextClickRef.current = true;
          }
        };
        inst.controls.addEventListener('dragging-changed', onDraggingChanged);
        inst.controls.addEventListener('objectChange', onObjectChange);
        // Axis-hover highlights also need a frame under on-demand rendering.
        inst.controls.addEventListener('change', onObjectChange);
        inst.controls.addEventListener('mouseUp', onMouseUp);
        if (inst.view) orthoGizmosRef.current[inst.view.axis] = inst.controls;
        unbinds.push(() => {
          inst.controls.removeEventListener('dragging-changed', onDraggingChanged);
          inst.controls.removeEventListener('objectChange', onObjectChange);
          inst.controls.removeEventListener('change', onObjectChange);
          inst.controls.removeEventListener('mouseUp', onMouseUp);
        });
      }
      ctxRef.current.requestRedraw();

      cleanup = () => {
        window.removeEventListener('keydown', onAltDown);
        window.removeEventListener('keyup', onAltUp);
        for (const fn of unbinds) fn();
        for (const inst of instances) {
          inst.controls.detach();
          ctxRef.current?.scene.remove(inst.helper);
          inst.controls.dispose();
          if (inst.view) {
            if (inst.view.controls) inst.view.controls.enabled = true;
            delete orthoGizmosRef.current[inst.view.axis];
          }
        }
        if (ctxRef.current) ctxRef.current.controls.enabled = true;
        ctxRef.current?.requestRedraw();
      };
    })();

    return () => {
      cancelled = true;
      cleanup();
    };
    // `projection`: each instance is bound to one camera, so the main-view
    // gizmo has to be rebuilt against whichever camera the toggle switched in.
  }, [
    isReady,
    selectedIds,
    transformMode,
    rotationAxisLock,
    onUpdateCuboid,
    annotations,
    projection,
  ]);

  // In-progress vertices for the polyline/polygon/keypoint 3D tools, plus the
  // groups holding committed vector annotations and the live preview.
  const pending3DRef = useRef<Array<[number, number, number]>>([]);
  const annoGroupRef = useRef<import('three').Group | null>(null);
  const labelGroupRef = useRef<import('three').Group | null>(null);
  // Horizontal-mode tags flip toward the camera each frame, like plane dimensions.
  const labelFacingsRef = useRef<DimensionTextFacing[]>([]);
  const previewGroupRef = useRef<import('three').Group | null>(null);

  // Redraw the in-progress 3D shape (dots + connecting line) into a preview group.
  const rebuild3DPreview = useCallback((THREE: typeof import('three')) => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    let pg = previewGroupRef.current;
    if (!pg) {
      pg = new THREE.Group();
      previewGroupRef.current = pg;
      scaledMarkerGroupsRef.current.add(pg);
      ctx.scene.add(pg);
    }
    clearGroup(pg);
    const pts = pending3DRef.current;
    if (pts.length === 0) return;
    const color = new THREE.Color(
      classColor(classesRef.current, activeClassIdRef.current ?? '')
    );
    const r = Math.max(0.02, cloudRadiusRef.current * 0.012);
    for (const [x, y, z] of pts) {
      const m = createPointMarker(THREE, {
        color: color.getHex(),
        radius: r,
        variant: 'dot',
      });
      m.position.set(x, y, z);
      pg.add(m);
    }
    if (pts.length >= 2) {
      const geo = new THREE.BufferGeometry().setFromPoints(
        pts.map(([x, y, z]) => new THREE.Vector3(x, y, z))
      );
      pg.add(new THREE.Line(geo, new THREE.LineBasicMaterial({color})));
    }
  }, []);
  const rebuild3DPreviewRef = useRef(rebuild3DPreview);
  rebuild3DPreviewRef.current = rebuild3DPreview;

  // Render committed 3D vector annotations (point/polyline/polygon/keypoints).
  useEffect(() => {
    if (!isReady) return;
    const ctx = ctxRef.current;
    if (!ctx) return;
    let cancelled = false;
    (async () => {
      const THREE = await import('three');
      if (cancelled || !ctxRef.current) return;
      let group = annoGroupRef.current;
      if (!group) {
        group = new THREE.Group();
        annoGroupRef.current = group;
        scaledMarkerGroupsRef.current.add(group);
        ctx.scene.add(group);
      }
      clearGroup(group);
      const dotR = Math.max(0.02, cloudRadius * 0.012);
      // 시퀀스의 보간한 가상 객체는 점선으로 그린다.
      const dashSize = Math.max(0.05, cloudRadius * 0.01);
      const lineFrom = (
        pts: Array<[number, number, number]>,
        color: import('three').Color,
        closed: boolean,
        opacity = 1,
        dashed = false
      ) => {
        const vecs = pts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
        if (closed && vecs.length > 0) vecs.push(vecs[0].clone());
        const geo = new THREE.BufferGeometry().setFromPoints(vecs);
        const mat = dashed
          ? new THREE.LineDashedMaterial({color, dashSize, gapSize: dashSize * 0.6})
          : new THREE.LineBasicMaterial({color});
        if (opacity < 1) {
          mat.transparent = true;
          mat.opacity = opacity;
        }
        const line = new THREE.Line(geo, mat);
        if (dashed) line.computeLineDistances();
        return line;
      };
      const dot = (
        x: number,
        y: number,
        z: number,
        color: import('three').Color,
        opacity = 1
      ) => {
        // 구 메시는 단색 원판으로 뭉개지고 뒤의 포인트를 가렸다 — 내부가 비치는
        // 링+핀 스프라이트(프리뷰와 동일 룩)로 그린다.
        const m = createPointMarker(THREE, {
          color: color.getHex(),
          radius: dotR,
          variant: 'dot',
        });
        if (opacity < 1) m.material.opacity = opacity;
        m.position.set(x, y, z);
        return m;
      };
      // Filled interior for a 3D polygon, matching the 2D canvas where
      // objectOpacity tints the fill and outline mode drops it.
      const face = (
        ring: Array<[number, number, number]>,
        color: import('three').Color
      ) => {
        const indices = triangulateRing3D(THREE, ring);
        if (indices.length === 0) return null;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(ring.flat(), 3));
        geo.setIndex(indices);
        return new THREE.Mesh(
          geo,
          new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: objectOpacity,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
      };
      for (const ann of annotations) {
        if (ann.isHidden) continue;
        const color = new THREE.Color(
          annotationColor(ann.id, ann.classId, classes, colorMode)
        );
        const virtual = isVirtualId(ann.id);
        if (ann.geometryType === 'point_3d') {
          const g = ann.geometry as Point3DGeometry;
          const m = dot(g.x, g.y, g.z, color, virtual ? 0.6 : 1);
          m.name = ann.id;
          group.add(m);
        } else if (ann.geometryType === 'polyline_3d') {
          const g = ann.geometry as Polyline3DGeometry;
          const line = lineFrom(g.points, color, false, 1, virtual);
          line.name = ann.id;
          group.add(line);
        } else if (ann.geometryType === 'polygon_3d') {
          const g = ann.geometry as Polygon3DGeometry;
          const line = lineFrom(g.exterior, color, true, 1, virtual);
          line.name = ann.id;
          group.add(line);
          if (fillMode === 'fill' && objectOpacity > 0) {
            const mesh = face(g.exterior, color);
            if (mesh) {
              mesh.name = ann.id;
              group.add(mesh);
            }
          }
        } else if (ann.geometryType === 'keypoints_3d') {
          const g = ann.geometry as Keypoints3DGeometry;
          for (const n of g.nodes) {
            // visible: solid; occluded: dim; absent: faint ghost (smaller).
            const v = nodeVisibility(n);
            const m = dot(n.x, n.y, n.z, color, v === 2 ? 1 : v === 1 ? 0.45 : 0.2);
            // 스케일은 렌더 직전 재계산이 덮어쓰므로, 축소는 직접 곱하지 않고
            // 배율(markerScale)로 넘겨 함께 곱해지게 한다.
            if (v === 0) m.userData['markerScale'] = 0.7;
            m.name = ann.id;
            group.add(m);
          }
          for (const [i, j] of g.edges ?? []) {
            const a = g.nodes[i];
            const b = g.nodes[j];
            if (a && b) {
              // A bone touching an absent joint renders faint.
              const ghost = nodeVisibility(a) === 0 || nodeVisibility(b) === 0;
              group.add(
                lineFrom(
                  [
                    [a.x, a.y, a.z],
                    [b.x, b.y, b.z],
                  ],
                  color,
                  false,
                  ghost ? 0.2 : 1,
                  virtual
                )
              );
            }
          }
        }
      }
      ctx.requestRedraw();
    })();
    return () => {
      cancelled = true;
    };
  }, [
    isReady,
    annotations,
    classes,
    selectedIds,
    objectOpacity,
    fillMode,
    colorMode,
    cloudRadius,
  ]);

  // Class-name tags over every labelable annotation, mirroring the 2D canvas.
  // Kept in their own group so toggling labels never rebuilds the shapes.
  useEffect(() => {
    if (!isReady) return;
    const ctx = ctxRef.current;
    if (!ctx) return;
    let cancelled = false;
    (async () => {
      const THREE = await import('three');
      if (cancelled || !ctxRef.current) return;
      let group = labelGroupRef.current;
      if (!group) {
        group = new THREE.Group();
        labelGroupRef.current = group;
        ctx.scene.add(group);
      }
      // Sprites share one static geometry inside three.js, so dispose only the
      // material and its canvas texture there; horizontal-mode tags own their
      // plane geometry and must release it too.
      labelFacingsRef.current = [];
      while (group.children.length > 0) {
        const child = group.children[0] as
          import('three').Sprite | import('three').Mesh;
        group.remove(child);
        const material = child.material as
          import('three').SpriteMaterial | import('three').MeshBasicMaterial;
        material.map?.dispose();
        material.dispose();
        if ((child as import('three').Mesh).isMesh) {
          (child as import('three').Mesh).geometry.dispose();
        }
      }
      if (showLabels) {
        const height = Math.max(0.04, cloudRadius * 0.035);
        // Horizontal tags lie in the ground plane; world axes fix the reading
        // direction so every tag lines up like a map annotation.
        const right = new THREE.Vector3(1, 0, 0);
        const textUp =
          upAxis === 'z' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, -1);
        const normal =
          upAxis === 'z' ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
        const front = new THREE.Quaternion().setFromRotationMatrix(
          new THREE.Matrix4().makeBasis(right, textUp, normal)
        );
        // Mirror image when seen from behind — pre-build the flipped rotation
        // and let the frame loop pick per camera side (same as dimensions).
        const back = front
          .clone()
          .multiply(
            new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI)
          );
        for (const ann of annotations) {
          if (ann.isHidden) continue;
          const anchor = annotationAnchor3D(ann, upAxis, height);
          if (!anchor) continue;
          const cls = classes.find(c => c.id === ann.classId);
          const made = makeLabelTexture(
            THREE,
            cls?.name ?? ann.geometryType,
            annotationColor(ann.id, ann.classId, classes, colorMode)
          );
          if (!made) continue;
          let tag: import('three').Object3D;
          if (labelTextMode === 'horizontal') {
            const mesh = new THREE.Mesh(
              new THREE.PlaneGeometry(height * made.aspect, height),
              new THREE.MeshBasicMaterial({
                map: made.texture,
                transparent: true,
                depthWrite: false,
                depthTest: false,
                side: THREE.DoubleSide,
              })
            );
            mesh.quaternion.copy(front);
            labelFacingsRef.current.push({
              object: mesh,
              normal: [normal.x, normal.y, normal.z],
              front,
              back,
            });
            tag = mesh;
          } else {
            const sprite = new THREE.Sprite(
              new THREE.SpriteMaterial({
                map: made.texture,
                transparent: true,
                depthWrite: false,
                depthTest: false,
              })
            );
            sprite.scale.set(height * made.aspect, height, 1);
            tag = sprite;
          }
          tag.position.set(...anchor);
          // Tags are decoration; picking must fall through to the shape itself.
          tag.raycast = () => {};
          group.add(tag);
        }
      }
      ctx.requestRedraw();
    })();
    return () => {
      cancelled = true;
    };
  }, [
    isReady,
    annotations,
    classes,
    showLabels,
    labelTextMode,
    colorMode,
    upAxis,
    cloudRadius,
  ]);

  // ---- CAD dimensions ---------------------------------------------------------
  // Everything is a scene object (fat lines, cone terminators, canvas-texture
  // text) rather than an HTML overlay, so dimensions survive into the ortho
  // mini-views and into captureSnapshot().
  useEffect(() => {
    if (!isReady) return;
    const ctx = ctxRef.current;
    if (!ctx) return;
    let cancelled = false;

    (async () => {
      const [THREE, lines] = await Promise.all([import('three'), loadLineModules()]);
      if (cancelled || !ctxRef.current) return;

      let group = dimGroupRef.current;
      if (!group) {
        group = new THREE.Group();
        dimGroupRef.current = group;
        ctx.scene.add(group);
      }
      // Each dimension is its own sub-group, so the shared clearGroup() would
      // leave the inner lines, cones and canvas textures behind.
      clearDimensionGroup(group);
      dimMaterialsRef.current = [];
      dimFacingsRef.current = [];

      const list = dimensions ?? [];
      const radius = cloudRadiusRef.current || 1;
      const render = dimensionStyle ?? DEFAULT_RENDER_STYLE;

      for (const dim of list) {
        if (dim.isHidden) continue;
        const built = buildDimensionObject(THREE, lines, dim, {
          radius,
          render,
          state: {
            selected: dim.id === selectedDimensionId,
            hovered: dim.id === hoveredDimensionId,
          },
        });
        group.add(built.group);
        dimMaterialsRef.current.push(...built.materials);
        if (built.facing) dimFacingsRef.current.push(built.facing);
      }

      // Derived W/H/D on the selected cuboid. These are recomputed from the box
      // every time it changes, which is why they track it — stored dimensions
      // hold free coordinates and deliberately do not follow anything.
      let autoGroup = dimAutoGroupRef.current;
      if (!autoGroup) {
        autoGroup = new THREE.Group();
        dimAutoGroupRef.current = autoGroup;
        ctx.scene.add(autoGroup);
      }
      clearDimensionGroup(autoGroup);
      if (showCuboidAutoDimensions) {
        for (const annotation of annotations ?? []) {
          if (annotation.geometryType !== 'cuboid') continue;
          if (annotation.isHidden) continue;
          if (!selectedIds?.includes(annotation.id)) continue;
          for (const auto of cuboidAutoDimensions(
            annotation.geometry as CuboidGeometry
          )) {
            const built = buildDimensionObject(THREE, lines, auto, {radius, render});
            autoGroup.add(built.group);
            dimMaterialsRef.current.push(...built.materials);
            if (built.facing) dimFacingsRef.current.push(built.facing);
          }
        }
      }

      ctxRef.current.requestRedraw();
    })();

    return () => {
      cancelled = true;
    };
  }, [
    isReady,
    dimensions,
    dimensionStyle,
    selectedDimensionId,
    hoveredDimensionId,
    cloudRadius,
    showCuboidAutoDimensions,
    annotations,
    selectedIds,
  ]);

  // ---- Guide lines ------------------------------------------------------------
  // Dashed reference lines that dimension endpoints snap to. Like dimensions they
  // are scene objects, so they show up in the ortho mini-views and snapshots.
  // Axis / infinite guides are clipped to the (slightly expanded) cloud AABB.
  useEffect(() => {
    if (!isReady) return;
    const ctx = ctxRef.current;
    if (!ctx) return;
    let cancelled = false;

    (async () => {
      const [THREE, lines] = await Promise.all([import('three'), loadLineModules()]);
      if (cancelled || !ctxRef.current) return;

      let group = guideGroupRef.current;
      if (!group) {
        group = new THREE.Group();
        guideGroupRef.current = group;
        ctx.scene.add(group);
      }
      clearGuideGroup(group);
      guideMaterialsRef.current = [];

      const list = guides ?? [];
      const radius = cloudRadiusRef.current || 1;
      const render = guideStyle ?? DEFAULT_GUIDE_STYLE;

      // Infinite guides are clipped to the cloud bounds expanded by a small margin
      // so they run just past the surface rather than stopping exactly on it.
      const box = cloudBoxRef.current;
      const c = cloudCenterRef.current;
      const margin = radius * 0.05;
      const bounds = box
        ? {
            min: [box.min.x - margin, box.min.y - margin, box.min.z - margin] as [
              number,
              number,
              number,
            ],
            max: [box.max.x + margin, box.max.y + margin, box.max.z + margin] as [
              number,
              number,
              number,
            ],
          }
        : {
            min: [c.x - radius, c.y - radius, c.z - radius] as [number, number, number],
            max: [c.x + radius, c.y + radius, c.z + radius] as [number, number, number],
          };

      for (const guide of list) {
        if (guide.isHidden) continue;
        const built = buildGuideObject(THREE, lines, guide, {
          bounds,
          radius,
          render,
          state: {
            selected: guide.id === selectedGuideId,
            hovered: guide.id === hoveredGuideId,
          },
        });
        if (!built) continue;
        group.add(built.group);
        guideMaterialsRef.current.push(...built.materials);
      }

      ctxRef.current.requestRedraw();
    })();

    return () => {
      cancelled = true;
    };
  }, [isReady, guides, guideStyle, selectedGuideId, hoveredGuideId, cloudRadius]);

  // ---- Dimension tool: placement, hover and drag editing ----------------------
  // Placement is click-driven: pick the two measured points, then a third click
  // (or a drag) settles how far the dimension line sits off them. The preview
  // reuses buildDimensionObject so what you drag is exactly what gets stored.
  const dimPreviewGroupRef = useRef<import('three').Group | null>(null);
  const snapMarkerGroupRef = useRef<import('three').Group | null>(null);
  // Filters the trailing click of orbit/pan drags (and of select gestures)
  // out of placement clicks. Shared by the dimension and guide tools.
  const placementClickGateRef = useRef(createPlacementClickGate());
  // Live marker appearance for the draw closures below — a style tweak must
  // not re-run the placement effects, so they read through a ref.
  const snapMarkerStyleRef = useRef(snapMarkerStyle);
  snapMarkerStyleRef.current = snapMarkerStyle;

  // Size the markers for the camera about to draw: right before each render
  // (main frame + every ortho dock view) work out how much world one screen
  // pixel covers at each marker, then either pin it to a constant pixel size
  // (the snap anchor) or keep its world size but clamp the resulting screen
  // diameter (vertex dots and edit handles). Zooming in must not blow a marker
  // up until it hides the very points being labelled — markers ignore depth, so
  // an oversized one paints straight over the cloud.
  const rescaleScreenMarkers = useCallback(
    (camera: import('three').Camera, viewportHeightPx: number) => {
      const groups = scaledMarkerGroupsRef.current;
      if (groups.size === 0 || viewportHeightPx <= 0) return;
      const persp = camera as import('three').PerspectiveCamera;
      const ortho = camera as import('three').OrthographicCamera;
      const isPersp = persp.isPerspectiveCamera === true;
      const isOrtho = ortho.isOrthographicCamera === true;
      if (!isPersp && !isOrtho) return;
      // controls may have moved the camera this frame; matrixWorld refreshes
      // only inside render(), so bring it up to date before reading the axes.
      camera.updateMatrixWorld();
      const e = camera.matrixWorld.elements;
      const orthoWorldPerPx = isOrtho
        ? (ortho.top - ortho.bottom) / (ortho.zoom * viewportHeightPx)
        : 0;
      const perspFactor = isPersp
        ? (2 * Math.tan((persp.fov * Math.PI) / 360)) / viewportHeightPx
        : 0;
      for (const group of groups) {
        for (const child of group.children) {
          const sprite = child as import('three').Sprite;
          const sizePx = sprite.userData['markerScreenSize'] as number | undefined;
          const worldSize = sprite.userData['markerWorldSize'] as number | undefined;
          if (typeof sizePx !== 'number' && typeof worldSize !== 'number') continue;
          let worldPerPx = orthoWorldPerPx;
          if (isPersp) {
            // View-space depth along the camera's -z axis (matrixWorld column 2
            // is +z, columns 12-14 the position); behind-camera markers keep
            // their last scale — the render culls them anyway.
            const depth = -(
              (sprite.position.x - e[12]) * e[8] +
              (sprite.position.y - e[13]) * e[9] +
              (sprite.position.z - e[14]) * e[10]
            );
            if (depth <= 1e-9) continue;
            worldPerPx = depth * perspFactor;
          }
          // markerPop: the spawn animation's transient factor. markerScale: a
          // persistent per-marker factor (absent keypoint nodes render smaller).
          const pop = sprite.userData['markerPop'] as number | undefined;
          const extra = sprite.userData['markerScale'] as number | undefined;
          const base =
            typeof sizePx === 'number'
              ? sizePx * worldPerPx
              : clampMarkerWorldSize(
                  worldSize as number,
                  (sprite.userData['markerVariant'] as PointMarkerVariant) ?? 'dot',
                  worldPerPx
                );
          const s = base * (pop ?? 1) * (extra ?? 1);
          sprite.scale.set(s, s, 1);
        }
      }
    },
    []
  );
  rescaleScreenMarkersRef.current = rescaleScreenMarkers;

  /**
   * Camera-scaled markers carry the scale of whichever camera drew last — often
   * an ortho dock view, whose frustum has nothing to do with the main one.
   * Pointer picking runs between frames, so put them back on the main camera
   * (and refresh their matrices, which only render() would otherwise do) before
   * raycasting the vertex dots / edit handles.
   */
  const syncScreenMarkersForPicking = useCallback(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    rescaleScreenMarkers(ctx.camera, ctx.renderer.domElement.clientHeight || 1);
    for (const group of scaledMarkerGroupsRef.current) group.updateMatrixWorld(true);
  }, [rescaleScreenMarkers]);
  const syncScreenMarkersForPickingRef = useRef(syncScreenMarkersForPicking);
  syncScreenMarkersForPickingRef.current = syncScreenMarkersForPicking;
  // In-progress dimension placement. Owned by the tool: tool/kind switches,
  // Esc and commits clear it — never the wiring effect's cleanup (see
  // placement-session.ts for the hover-wipe regression this prevents).
  const dimSessionRef = useRef(createPlacementSession());
  const dimPlaneRef = useRef<DimensionPlane>('xy');
  const dimAxisRef = useRef<DimensionAxis>('x');
  const dimDragRef = useRef<{
    id: string;
    mode: 'offset' | 'text' | 'point';
    pointIndex: number;
  } | null>(null);

  // Object-snap candidates harvested from the annotations already in the scene.
  // Snapping is input assistance only: the picked coordinate is copied into the
  // dimension, which then stands on its own (see the plan's constraint #1).
  const snapCandidates = useMemo<SnapCandidate[]>(() => {
    const out: SnapCandidate[] = [];
    for (const a of annotations ?? []) {
      if (a.isHidden) continue;
      if (a.geometryType === 'cuboid') {
        out.push(...cuboidSnapPoints(a.geometry as CuboidGeometry));
      } else if (VECTOR_3D_TYPES.has(a.geometryType)) {
        out.push(...vertexSnapPoints(a.geometryType, a.geometry as Vector3DGeometry));
      }
    }
    // Guide endpoints and guide-pair intersections snap like any other object;
    // the on-line (anywhere-along-a-guide) snap is resolved per-cursor below.
    out.push(...guideDiscreteSnaps(guides ?? [], (cloudRadius || 1) * 0.02));
    return out;
  }, [annotations, guides, cloudRadius]);

  /** Project one world point to main-view pixels for snap distance tests. */
  const projectForSnap = useCallback(
    (p: readonly [number, number, number]) => {
      const projected = projectWorldPoints([[p[0], p[1], p[2]]]);
      if (!projected || projected.length === 0) return null;
      const {left, top, inFront, w} = projected[0];
      return {x: left, y: top, inFront, w};
    },
    [projectWorldPoints]
  );

  /** Slightly-expanded cloud AABB, used to clip guide lines for on-line snapping. */
  const computeSnapBounds = useCallback(() => {
    const radius = cloudRadiusRef.current || 1;
    const box = cloudBoxRef.current;
    const c = cloudCenterRef.current;
    const m = radius * 0.05;
    return box
      ? {
          min: [box.min.x - m, box.min.y - m, box.min.z - m] as [
            number,
            number,
            number,
          ],
          max: [box.max.x + m, box.max.y + m, box.max.z + m] as [
            number,
            number,
            number,
          ],
        }
      : {
          min: [c.x - radius, c.y - radius, c.z - radius] as [number, number, number],
          max: [c.x + radius, c.y + radius, c.z + radius] as [number, number, number],
        };
  }, []);

  /**
   * Best snap under the cursor: the nearest discrete object-snap versus the
   * nearest point anywhere along a guide line, whichever is closer on screen.
   * Shared by both the dimension and guide placement tools.
   */
  const resolveSnap = useCallback(
    (x: number, y: number): SnapCandidate | null => {
      const settings = snapSettings ?? DEFAULT_SNAP_SETTINGS;
      const discrete = pickBestSnap(
        filterBySettings(snapCandidates, settings),
        {x, y},
        projectForSnap
      );
      if (!settings.guide) return discrete;
      const line = closestPointOnGuidesToCursor(
        guides ?? [],
        computeSnapBounds(),
        {x, y},
        projectForSnap
      );
      if (!line) return discrete;
      if (!discrete) return line.candidate;
      const dp = projectForSnap(discrete.position);
      const discreteDist = dp ? Math.hypot(dp.x - x, dp.y - y) : Infinity;
      return line.dist < discreteDist ? line.candidate : discrete;
    },
    [snapCandidates, snapSettings, projectForSnap, guides, computeSnapBounds]
  );
  const resolveSnapRef = useRef(resolveSnap);
  resolveSnapRef.current = resolveSnap;

  /**
   * Where the cursor ray meets the horizontal plane at the estimated ground
   * height — the standalone half of ground snap (cloud pick off, or the click
   * landing off-cloud). Hits outside the expanded cloud bounds are rejected so
   * a near-horizontal ray can't place a point kilometres away.
   */
  const rayOnGroundPlane = useCallback(
    (
      THREE: typeof import('three'),
      cx: number,
      cy: number,
      height: number,
      upAxis: 'y' | 'z'
    ): [number, number, number] | null => {
      const ctx = ctxRef.current;
      if (!ctx) return null;
      const dom = ctx.renderer.domElement;
      const ndc = new THREE.Vector2(
        (cx / dom.clientWidth) * 2 - 1,
        -(cy / dom.clientHeight) * 2 + 1
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(ndc, ctx.camera);
      const normal =
        upAxis === 'z' ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
      const plane = new THREE.Plane(normal, -height);
      const hit = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(plane, hit)) return null;
      // Clip to the cloud's horizontal footprint (the up-axis bound is skipped:
      // the estimated ground may sit slightly under the box).
      const bounds = computeSnapBounds();
      const inX = hit.x >= bounds.min[0] && hit.x <= bounds.max[0];
      const inHoriz =
        upAxis === 'z'
          ? inX && hit.y >= bounds.min[1] && hit.y <= bounds.max[1]
          : inX && hit.z >= bounds.min[2] && hit.z <= bounds.max[2];
      if (!inHoriz) return null;
      return [hit.x, hit.y, hit.z];
    },
    [computeSnapBounds]
  );

  /**
   * The point a placement click at (x, y) would take: object snap first, else
   * a cloud pick — pressed down to the estimated ground while the ground
   * toggle is on — else the cursor ray dropped onto the ground plane. Shared
   * by the dimension and guide tools so the snap marker and the committed
   * point always agree.
   */
  const resolvePlacementCandidate = useCallback(
    (THREE: typeof import('three'), x: number, y: number): SnapCandidate | null => {
      const settings = snapSettings ?? DEFAULT_SNAP_SETTINGS;
      const ground = settings.ground
        ? {
            height: getGroundHeightRef.current(upAxisRef.current),
            upAxis: upAxisRef.current,
          }
        : null;
      return resolvePlacementPoint(
        resolveSnap(x, y),
        () => {
          const picked = pickCloudPointAtRef.current(THREE, x, y);
          return picked ? [picked.x, picked.y, picked.z] : null;
        },
        settings,
        ground,
        ground
          ? () => rayOnGroundPlane(THREE, x, y, ground.height, ground.upAxis)
          : undefined
      );
    },
    [resolveSnap, snapSettings, rayOnGroundPlane]
  );
  const resolvePlacementCandidateRef = useRef(resolvePlacementCandidate);
  resolvePlacementCandidateRef.current = resolvePlacementCandidate;

  const onSnapChangeRef = useRef(onSnapChange);
  onSnapChangeRef.current = onSnapChange;

  /**
   * Tell the page which point the marker sits on, so the status bar can read
   * out the coordinate the next click would take.
   *
   * The hover probe redraws the marker once per frame, and a page state change
   * per frame is a re-render per frame — so an unmoved snap stays silent. The
   * key deliberately leaves the marker style out: restyling the marker does not
   * move the point, and the readout would only churn for it.
   */
  const reportedSnapKeyRef = useRef('');
  const reportSnap = useCallback((candidate: SnapCandidate | null) => {
    const key = candidate
      ? `${candidate.source}:${candidate.kind ?? ''}:${candidate.position.join(',')}`
      : '';
    if (reportedSnapKeyRef.current === key) return;
    reportedSnapKeyRef.current = key;
    onSnapChangeRef.current?.(candidate);
  }, []);

  /**
   * Mark the snap the next click will take. Corner/edge/face/centre each get
   * their own colour so the user can tell which kind of point they are on,
   * unless the display settings force a single colour (snap-marker-style).
   *
   * Shared by every placement tool — dimension, guide, cuboid and the 3D
   * vector/comment tools — so one marker (and one style) speaks for all of
   * them. Redrawing on every mouse move would churn geometry for nothing, so
   * an unchanged candidate short-circuits; the key carries the style too, so a
   * settings tweak still redraws on the next move.
   */
  const drawSnapMarker = useCallback(
    (THREE: typeof import('three'), candidate: SnapCandidate | null) => {
      const context = ctxRef.current;
      if (!context) return;
      reportSnap(candidate);
      let group = snapMarkerGroupRef.current;
      if (!group) {
        group = new THREE.Group();
        snapMarkerGroupRef.current = group;
        scaledMarkerGroupsRef.current.add(group);
        context.scene.add(group);
      }
      const style = snapMarkerStyleRef.current;
      const key = candidate
        ? `${candidate.source}:${candidate.kind ?? ''}:${candidate.position.join(',')}:${style?.scale ?? 1}:${style?.color ?? 'auto'}`
        : '';
      if (group.userData.snapKey === key) return;
      group.userData.snapKey = key;
      clearGroup(group);
      if (candidate) {
        const marker = createPointMarker(THREE, {
          color: snapMarkerColor(candidate, style),
          radius: snapMarkerRadius(cloudRadiusRef.current || 1, style),
          // Constant on-screen size — rescaleScreenMarkers owns the scale.
          screenRadius: snapMarkerScreenRadius(style),
        });
        marker.position.set(...candidate.position);
        group.add(marker);
        popPointMarker(marker, () => ctxRef.current?.requestRedraw());
      }
      context.requestRedraw();
    },
    [reportSnap]
  );
  const drawSnapMarkerRef = useRef(drawSnapMarker);
  drawSnapMarkerRef.current = drawSnapMarker;

  /** Drop the snap marker (tool teardown, pointer leaving the canvas). */
  const clearSnapMarker = useCallback(() => {
    reportSnap(null);
    const group = snapMarkerGroupRef.current;
    if (!group || group.children.length === 0) return;
    clearGroup(group);
    group.userData.snapKey = undefined;
    ctxRef.current?.requestRedraw();
  }, [reportSnap]);
  const clearSnapMarkerRef = useRef(clearSnapMarker);
  clearSnapMarkerRef.current = clearSnapMarker;

  /**
   * Where the cursor ray meets the dimension's own plane. Offset and text drags
   * both need a world point constrained to that plane, otherwise the dimension
   * would leave the axis plane it is pinned to.
   */
  const rayOnDimensionPlane = useCallback(
    (
      THREE: typeof import('three'),
      cx: number,
      cy: number,
      origin: readonly [number, number, number],
      plane: DimensionPlane
    ): [number, number, number] | null => {
      const ctx = ctxRef.current;
      if (!ctx) return null;
      const dom = ctx.renderer.domElement;
      const ndc = new THREE.Vector2(
        (cx / dom.clientWidth) * 2 - 1,
        -(cy / dom.clientHeight) * 2 + 1
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(ndc, ctx.camera);
      const n = planeNormal(plane);
      const mathPlane = new THREE.Plane(
        new THREE.Vector3(n[0], n[1], n[2]).normalize(),
        -(n[0] * origin[0] + n[1] * origin[1] + n[2] * origin[2])
      );
      const hit = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(mathPlane, hit)) return null;
      return [hit.x, hit.y, hit.z];
    },
    []
  );

  /** Signed offset that puts the dimension line under the cursor. */
  const offsetFromCursor = useCallback(
    (
      THREE: typeof import('three'),
      cx: number,
      cy: number,
      geo: DimensionGeometry,
      kind: DimensionKind
    ): number | null => {
      const anchor = geo.points[0];
      const hit = rayOnDimensionPlane(THREE, cx, cy, anchor, geo.plane);
      if (!hit) return null;
      const perp = offsetDirection(kind, geo);
      return (
        (hit[0] - anchor[0]) * perp[0] +
        (hit[1] - anchor[1]) * perp[1] +
        (hit[2] - anchor[2]) * perp[2]
      );
    },
    [rayOnDimensionPlane]
  );

  useEffect(() => {
    if (!isReady) return;
    const ctx = ctxRef.current;
    if (!ctx) return;
    const dom = ctx.renderer.domElement;
    let disposed = false;
    let THREE: typeof import('three') | null = null;
    let lines: Awaited<ReturnType<typeof loadLineModules>> | null = null;

    (async () => {
      const [three, lineMods] = await Promise.all([import('three'), loadLineModules()]);
      if (disposed) return;
      THREE = three;
      lines = lineMods;
    })();

    const clearPreview = () => {
      const group = dimPreviewGroupRef.current;
      if (group) clearDimensionGroup(group);
      ctxRef.current?.requestRedraw();
    };

    /** Draw the in-progress dimension exactly as it will be stored. */
    const drawPreview = (geo: DimensionGeometry, kind: DimensionKind) => {
      const context = ctxRef.current;
      if (!THREE || !lines || !context) return;
      let group = dimPreviewGroupRef.current;
      if (!group) {
        group = new THREE.Group();
        dimPreviewGroupRef.current = group;
        context.scene.add(group);
      }
      clearDimensionGroup(group);
      const built = buildDimensionObject(
        THREE,
        lines,
        {
          id: '__preview__',
          kind,
          geometry: geo,
          label: null,
        },
        {
          radius: cloudRadiusRef.current || 1,
          render: dimensionStyle ?? DEFAULT_RENDER_STYLE,
        }
      );
      group.add(built.group);
      // The preview shares the draw loop's resolution bookkeeping.
      dimMaterialsRef.current.push(...built.materials);
      if (built.facing) dimFacingsRef.current.push(built.facing);
      context.requestRedraw();
    };

    /** Marker for the snap the next click will take (shared appearance). */
    const drawSnapMarker = (candidate: SnapCandidate | null) => {
      if (!THREE) return;
      drawSnapMarkerRef.current(THREE, candidate);
    };

    /** Cursor ray meeting a camera-facing plane through an anchor — fallback
     *  rubber-band endpoint when nothing snaps under the cursor (same trick as
     *  the guide tool's segment preview). */
    const cursorOnAnchorPlane = (
      cx: number,
      cy: number,
      anchor: readonly [number, number, number]
    ): [number, number, number] | null => {
      const context = ctxRef.current;
      if (!THREE || !context) return null;
      const ndc = new THREE.Vector2(
        (cx / dom.clientWidth) * 2 - 1,
        -(cy / dom.clientHeight) * 2 + 1
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(ndc, context.camera);
      const camDir = new THREE.Vector3();
      context.camera.getWorldDirection(camDir);
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
        camDir,
        new THREE.Vector3(anchor[0], anchor[1], anchor[2])
      );
      const hit = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(plane, hit)) return null;
      return [hit.x, hit.y, hit.z];
    };

    /** Dashed rubber line for the one state that can't form a dimension yet
     *  (angle with a single vertex placed): links the point to the cursor so
     *  the first click visibly "took". */
    const drawRubberLine = (
      a: readonly [number, number, number],
      b: readonly [number, number, number]
    ) => {
      const context = ctxRef.current;
      if (!THREE || !context) return;
      let group = dimPreviewGroupRef.current;
      if (!group) {
        group = new THREE.Group();
        dimPreviewGroupRef.current = group;
        context.scene.add(group);
      }
      clearDimensionGroup(group);
      const radius = cloudRadiusRef.current || 1;
      const geometry = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(a[0], a[1], a[2]),
        new THREE.Vector3(b[0], b[1], b[2]),
      ]);
      const material = new THREE.LineDashedMaterial({
        color: 0x94a3b8,
        dashSize: radius * 0.02,
        gapSize: radius * 0.012,
        transparent: true,
        opacity: 0.9,
        depthTest: false,
      });
      const line = new THREE.Line(geometry, material);
      // Dashes only render once line distances exist.
      line.computeLineDistances();
      line.renderOrder = 996;
      group.add(line);
      context.requestRedraw();
    };

    /** Which dimension (if any) sits under the cursor. */
    const pickDimension = (cx: number, cy: number): string | null => {
      const context = ctxRef.current;
      const group = dimGroupRef.current;
      if (!THREE || !context || !group || group.children.length === 0) return null;
      const ndc = new THREE.Vector2(
        (cx / dom.clientWidth) * 2 - 1,
        -(cy / dom.clientHeight) * 2 + 1
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(ndc, context.camera);
      // Line2 measures the hit in screen space; without a threshold a 2px line
      // is essentially unclickable.
      raycaster.params.Line2 = {threshold: 12};
      const hits = raycaster.intersectObjects(group.children, true);
      for (const hit of hits) {
        let obj: import('three').Object3D | null = hit.object;
        while (obj) {
          const id = obj.userData?.dimensionId;
          if (typeof id === 'string') return id;
          obj = obj.parent;
        }
      }
      return null;
    };

    const localPos = (e: PointerEvent | MouseEvent) => {
      const rect = dom.getBoundingClientRect();
      return {x: e.clientX - rect.left, y: e.clientY - rect.top};
    };

    const finishPending = () => {
      dimSessionRef.current.clear();
      onDimensionPlacementChange?.(0);
      clearPreview();
    };

    // Esc reaches a live placement through cancelPendingShape so the editor
    // can treat it as the top layer and not also peel selection or the tool.
    cancelDimPlacementRef.current = () => {
      if (dimSessionRef.current.count === 0) return false;
      finishPending();
      return true;
    };

    /** Geometry for the points picked so far, at the given offset. */
    const pendingGeometry = (offset: number): DimensionGeometry => {
      const pts = dimSessionRef.current.points();
      return {
        points: pts,
        plane: dimPlaneRef.current,
        offset,
        // axis is only valid — and required — for the axis kind.
        ...(dimensionKind === 'axis' ? {axis: dimAxisRef.current} : {}),
      };
    };

    /**
     * Reshaping a dimension is a left-drag — the same button that orbits — so
     * the camera has to stand down for the gesture. OrbitControls (and the
     * free-rotate path) both re-check `enabled` inside their move handlers,
     * so flipping it here still catches the gesture their pointerdown began.
     */
    const setOrbitEnabled = (enabled: boolean) => {
      const context = ctxRef.current;
      if (context) context.controls.enabled = enabled;
    };

    /**
     * End of a reshape drag. Watched from `window` rather than the canvas
     * because this effect re-registers on every dimension update — including
     * the ones the drag itself emits — so a canvas-bound listener could be
     * swapped out mid-gesture and leave the camera locked.
     */
    const endDrag = (e: PointerEvent) => {
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
      if (!dimDragRef.current) return;
      dimDragRef.current = null;
      setOrbitEnabled(true);
      if (dom.hasPointerCapture(e.pointerId)) dom.releasePointerCapture(e.pointerId);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || !THREE) return;
      if (activeTool !== 'dimension') return;
      placementClickGateRef.current.pointerDown(e.clientX, e.clientY);
      const {x, y} = localPos(e);

      // Grab an existing dimension first so a click on one edits rather than
      // starting a new measurement.
      if (dimSessionRef.current.count === 0) {
        const hitId = pickDimension(x, y);
        if (hitId) {
          // The trailing click of this select/drag gesture must not fall
          // through to placement — it used to start a stray measurement.
          placementClickGateRef.current.suppressNextClick();
          onSelectDimension?.(hitId);
          const target = (dimensions ?? []).find(d => d.id === hitId);
          if (target && !target.isLocked) {
            dimDragRef.current = {id: hitId, mode: 'offset', pointIndex: -1};
            setOrbitEnabled(false);
            window.addEventListener('pointerup', endDrag);
            window.addEventListener('pointercancel', endDrag);
            dom.setPointerCapture(e.pointerId);
          }
          return;
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!THREE) return;
      const {x, y} = localPos(e);

      // Drag in progress: keep reshaping the grabbed dimension.
      const drag = dimDragRef.current;
      if (drag) {
        const target = (dimensions ?? []).find(d => d.id === drag.id);
        if (!target) return;
        const next = offsetFromCursor(THREE, x, y, target.geometry, target.kind);
        if (next !== null) {
          onUpdateDimension?.(drag.id, {...target.geometry, offset: next});
        }
        return;
      }

      if (activeTool !== 'dimension') return;

      // Placing: once both points exist the cursor drives the offset preview.
      const pending = dimSessionRef.current;
      const needed = dimensionKind === 'angle' ? 3 : 2;
      if (pending.count === needed) {
        const geo = pendingGeometry(0);
        const next = offsetFromCursor(THREE, x, y, geo, dimensionKind);
        drawPreview({...geo, offset: next ?? 0}, dimensionKind);
        return;
      }

      // While placing the first points, show which snap the click will take —
      // the full resolver (object snap > cloud pick > ground plane), so the
      // marker always matches the point a click would commit and a plain
      // cloud pick is visible before clicking.
      const candidate = resolvePlacementCandidate(THREE, x, y);
      drawSnapMarker(candidate);
      if (pending.count > 0) {
        // Rubber band: preview the dimension with the cursor standing in for
        // the next point, so the click that placed the first point visibly
        // "took" (aligned/axis show the live measurement; an angle with one
        // vertex can't form yet, so it gets a dashed link line instead).
        const pts = pending.points();
        const cur =
          candidate?.position ?? cursorOnAnchorPlane(x, y, pts[pts.length - 1]);
        if (!cur) {
          clearPreview();
        } else if (dimensionKind !== 'angle') {
          drawPreview(
            {
              points: [pts[0], cur],
              plane: autoPlaneFor(pts[0], cur),
              offset: 0,
              ...(dimensionKind === 'axis' ? {axis: dominantAxis(pts[0], cur)} : {}),
            },
            dimensionKind
          );
        } else if (pending.count === 2) {
          drawPreview(
            {
              points: [pts[0], pts[1], cur],
              plane: planeForNormal(planeNormalFrom(pts[0], pts[1], cur)),
              offset: 0,
            },
            'angle'
          );
        } else {
          drawRubberLine(pts[0], cur);
        }
        // Mid-placement the pointer belongs to the tool; skip hover reporting
        // (like the guide tool) so parent re-renders can't disturb the session.
        return;
      }

      // Idle: report what the cursor is over so the render effect can highlight.
      const hitId = pickDimension(x, y);
      if (hitId !== hoveredDimensionId) onHoverDimension?.(hitId);
    };

    const onClick = (e: MouseEvent) => {
      if (!THREE) return;
      if (activeTool !== 'dimension') return;
      // Ignore the trailing click of an orbit/pan drag — without this every
      // left-drag rotation would also place a dimension point.
      if (!placementClickGateRef.current.acceptClick(e.clientX, e.clientY)) {
        return;
      }
      const {x, y} = localPos(e);
      const pending = dimSessionRef.current;
      // angle 은 꼭짓점을 포함해 세 점을 받는다.
      const requiredPoints = dimensionKind === 'angle' ? 3 : 2;

      if (pending.count < requiredPoints) {
        // Object snap wins over the raw cloud pick: a box corner is the point
        // the user meant, even when a stray cloud point sits nearer the
        // cursor. Ground snap presses a cloud pick down to the ground plane —
        // resolvePlacementPoint owns that priority. A miss is silently
        // ignored: the snap marker already shows when a click will take, so
        // the old "click on a point" toast was just noise.
        const candidate = resolvePlacementCandidate(THREE, x, y);
        if (!candidate) {
          return;
        }
        pending.add(candidate.position);
        onDimensionPlacementChange?.(pending.count);
        if (pending.count === requiredPoints) {
          const pts = pending.points();
          if (dimensionKind === 'angle') {
            // Three points define their own plane; snap it to the nearest axis
            // plane so the arc still reads as a drawing.
            dimPlaneRef.current = planeForNormal(
              planeNormalFrom(pts[0], pts[1], pts[2])
            );
          } else {
            // Pick the plane the line lies flattest in; the user can still
            // change it afterwards from the properties panel.
            dimPlaneRef.current = autoPlaneFor(pts[0], pts[1]);
          }
          if (dimensionKind === 'axis') {
            dimAxisRef.current = dominantAxis(pts[0], pts[1]);
          }
          drawPreview(pendingGeometry(0), dimensionKind);
        }
        return;
      }

      // The click after the last point settles the offset and commits.
      const geo = pendingGeometry(0);
      const offset = offsetFromCursor(THREE, x, y, geo, dimensionKind) ?? 0;
      onAddDimension?.(dimensionKind, {...geo, offset});
      finishPending();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedDimensionId) {
        const target = document.activeElement;
        // Don't hijack Delete while the user is typing in a panel field.
        if (
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          (target instanceof HTMLElement && target.isContentEditable)
        ) {
          return;
        }
        onSelectDimension?.(null);
        onDeleteDimension?.(selectedDimensionId);
      }
    };

    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('click', onClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      disposed = true;
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('click', onClick);
      window.removeEventListener('keydown', onKeyDown);
      // The placement session survives on purpose: hover/selection/settings
      // deps re-run this effect mid-placement and must not drop placed points.
      const group = dimPreviewGroupRef.current;
      if (group) clearDimensionGroup(group);
      reportSnap(null);
      const markers = snapMarkerGroupRef.current;
      if (markers) {
        clearGroup(markers);
        markers.userData.snapKey = undefined;
      }
    };
  }, [
    isReady,
    activeTool,
    dimensions,
    dimensionKind,
    dimensionStyle,
    hoveredDimensionId,
    selectedDimensionId,
    offsetFromCursor,
    onAddDimension,
    onUpdateDimension,
    onSelectDimension,
    onHoverDimension,
    onDeleteDimension,
    onDimensionPlacementChange,
    snapSettings,
    resolveSnap,
    resolvePlacementCandidate,
    reportSnap,
  ]);

  // Switching tools or dimension kinds is the one implicit reset of a
  // half-made placement (Esc and commit are the explicit ones) — hover,
  // selection or snap-setting changes must never drop placed points.
  useEffect(() => {
    dimSessionRef.current.clear();
    onDimensionPlacementChange?.(0);
  }, [activeTool, dimensionKind, onDimensionPlacementChange]);

  // ---- Guide tool: placement, selection and hover -----------------------------
  // Axis guides commit on one click (a picked point + the tool's current axis);
  // segment guides take two clicks. Placement reuses the same object-snap
  // pipeline as the dimension tool. Endpoint editing lives in the panel, not here.
  const guidePreviewGroupRef = useRef<import('three').Group | null>(null);
  // In-progress guide placement — same ownership contract as dimSessionRef.
  const guideSessionRef = useRef(createPlacementSession());
  useEffect(() => {
    if (!isReady) return;
    const ctx = ctxRef.current;
    if (!ctx) return;
    const dom = ctx.renderer.domElement;
    let disposed = false;
    let THREE: typeof import('three') | null = null;
    let lines: Awaited<ReturnType<typeof loadLineModules>> | null = null;

    (async () => {
      const [three, lineMods] = await Promise.all([import('three'), loadLineModules()]);
      if (disposed) return;
      THREE = three;
      lines = lineMods;
    })();

    const requiredPoints = guideKind === 'axis' ? 1 : 2;

    // Slightly-expanded cloud AABB used to clip axis / infinite guide previews.
    const boundsNow = () => {
      const radius = cloudRadiusRef.current || 1;
      const box = cloudBoxRef.current;
      const c = cloudCenterRef.current;
      const m = radius * 0.05;
      return box
        ? {
            min: [box.min.x - m, box.min.y - m, box.min.z - m] as [
              number,
              number,
              number,
            ],
            max: [box.max.x + m, box.max.y + m, box.max.z + m] as [
              number,
              number,
              number,
            ],
          }
        : {
            min: [c.x - radius, c.y - radius, c.z - radius] as [number, number, number],
            max: [c.x + radius, c.y + radius, c.z + radius] as [number, number, number],
          };
    };

    const localPos = (e: PointerEvent | MouseEvent) => {
      const rect = dom.getBoundingClientRect();
      return {x: e.clientX - rect.left, y: e.clientY - rect.top};
    };

    const clearPreview = () => {
      const group = guidePreviewGroupRef.current;
      if (group) clearGuideGroup(group);
      ctxRef.current?.requestRedraw();
    };

    /** Draw the in-progress guide exactly as it will be stored. */
    const drawPreview = (kind: GuideKind, geometry: GuideGeometry) => {
      const context = ctxRef.current;
      if (!THREE || !lines || !context) return;
      let group = guidePreviewGroupRef.current;
      if (!group) {
        group = new THREE.Group();
        guidePreviewGroupRef.current = group;
        context.scene.add(group);
      }
      clearGuideGroup(group);
      const built = buildGuideObject(
        THREE,
        lines,
        {id: '__guide_preview__', kind, geometry, label: null},
        {
          bounds: boundsNow(),
          radius: cloudRadiusRef.current || 1,
          render: guideStyle ?? DEFAULT_GUIDE_STYLE,
        }
      );
      if (built) {
        group.add(built.group);
        // Share the draw loop's resolution bookkeeping so the preview is crisp.
        guideMaterialsRef.current.push(...built.materials);
      }
      context.requestRedraw();
    };

    /** Marker for the snap the next click will take (shared appearance). */
    const drawSnapMarker = (candidate: SnapCandidate | null) => {
      if (!THREE) return;
      drawSnapMarkerRef.current(THREE, candidate);
    };

    /** Which guide (if any) sits under the cursor. */
    const pickGuide = (cx: number, cy: number): string | null => {
      const context = ctxRef.current;
      const group = guideGroupRef.current;
      if (!THREE || !context || !group || group.children.length === 0) return null;
      const ndc = new THREE.Vector2(
        (cx / dom.clientWidth) * 2 - 1,
        -(cy / dom.clientHeight) * 2 + 1
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(ndc, context.camera);
      raycaster.params.Line2 = {threshold: 12};
      const hits = raycaster.intersectObjects(group.children, true);
      for (const hit of hits) {
        let obj: import('three').Object3D | null = hit.object;
        while (obj) {
          const id = obj.userData?.guideId;
          if (typeof id === 'string') return id;
          obj = obj.parent;
        }
      }
      return null;
    };

    /** Cursor ray meeting a camera-facing plane through an anchor (rubber band). */
    const cursorOnAnchorPlane = (
      cx: number,
      cy: number,
      anchor: readonly [number, number, number]
    ): [number, number, number] | null => {
      const context = ctxRef.current;
      if (!THREE || !context) return null;
      const ndc = new THREE.Vector2(
        (cx / dom.clientWidth) * 2 - 1,
        -(cy / dom.clientHeight) * 2 + 1
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(ndc, context.camera);
      const camDir = new THREE.Vector3();
      context.camera.getWorldDirection(camDir);
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
        camDir,
        new THREE.Vector3(anchor[0], anchor[1], anchor[2])
      );
      const hit = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(plane, hit)) return null;
      return [hit.x, hit.y, hit.z];
    };

    const finishPending = () => {
      guideSessionRef.current.clear();
      clearPreview();
    };

    // Same contract as the dimension tool: Esc cancels via cancelPendingShape.
    cancelGuidePlacementRef.current = () => {
      if (guideSessionRef.current.count === 0) return false;
      finishPending();
      return true;
    };

    /** Snap-or-cloud pick for a placement click (ground snap included). */
    const pickPoint = (x: number, y: number): [number, number, number] | null => {
      if (!THREE) return null;
      return resolvePlacementCandidate(THREE, x, y)?.position ?? null;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || !THREE || activeTool !== 'guide') return;
      placementClickGateRef.current.pointerDown(e.clientX, e.clientY);
      if (guideSessionRef.current.count > 0) return;
      const {x, y} = localPos(e);
      const hitId = pickGuide(x, y);
      if (hitId) {
        onSelectGuide?.(hitId);
        // The trailing click selects only — it must not start a placement.
        placementClickGateRef.current.suppressNextClick();
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!THREE || activeTool !== 'guide') return;
      const {x, y} = localPos(e);
      const pending = guideSessionRef.current;

      if (pending.count < requiredPoints) {
        // The full resolver (object snap > cloud pick > ground plane), so the
        // marker always shows the exact candidate the click would commit.
        const snapped = resolvePlacementCandidate(THREE, x, y);
        drawSnapMarker(snapped);

        if (guideKind === 'segment' && pending.count === 1) {
          const anchor = pending.points()[0];
          const end = snapped ? snapped.position : cursorOnAnchorPlane(x, y, anchor);
          if (end) drawPreview('segment', {points: [anchor, end]});
          else clearPreview();
        } else if (guideKind === 'axis' && snapped) {
          drawPreview('axis', {points: [snapped.position], axis: guideAxis});
        } else {
          clearPreview();
        }
        return;
      }

      // Idle: report what the cursor is over so the render effect can highlight.
      const hitId = pickGuide(x, y);
      if (hitId !== hoveredGuideId) onHoverGuide?.(hitId);
    };

    // Placement commits on click; snapping/cloud pick happens here so the marker
    // preview and the committed point use the same source.
    const onClickPlace = (e: MouseEvent) => {
      if (!THREE || activeTool !== 'guide') return;
      // Ignore the trailing click of an orbit/pan drag — without this every
      // left-drag rotation would also place (or, for axis guides, commit) a
      // guide point.
      if (!placementClickGateRef.current.acceptClick(e.clientX, e.clientY)) {
        return;
      }
      const {x, y} = localPos(e);
      const point = pickPoint(x, y);
      // A miss is silently ignored — the snap marker already previews when a
      // click will take (same contract as the dimension tool).
      if (!point) {
        return;
      }
      const pending = guideSessionRef.current;
      pending.add(point);
      if (pending.count >= requiredPoints) {
        const pts = pending.points();
        if (guideKind === 'axis') {
          onAddGuide?.('axis', {points: [pts[0]], axis: guideAxis});
        } else {
          onAddGuide?.('segment', {points: [pts[0], pts[1]]});
        }
        finishPending();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedGuideId) {
        const target = document.activeElement;
        // Don't hijack Delete while the user is typing in a panel field.
        if (
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          (target instanceof HTMLElement && target.isContentEditable)
        ) {
          return;
        }
        onSelectGuide?.(null);
        onDeleteGuide?.(selectedGuideId);
      }
    };

    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('click', onClickPlace);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      disposed = true;
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('click', onClickPlace);
      window.removeEventListener('keydown', onKeyDown);
      // The placement session survives on purpose — same contract as the
      // dimension tool's cleanup above.
      const group = guidePreviewGroupRef.current;
      if (group) clearGuideGroup(group);
      reportSnap(null);
      const markers = snapMarkerGroupRef.current;
      if (markers) {
        clearGroup(markers);
        markers.userData.snapKey = undefined;
      }
    };
  }, [
    isReady,
    activeTool,
    guideKind,
    guideAxis,
    guideStyle,
    hoveredGuideId,
    selectedGuideId,
    onAddGuide,
    onSelectGuide,
    onHoverGuide,
    onDeleteGuide,
    snapSettings,
    resolveSnap,
    resolvePlacementCandidate,
    reportSnap,
  ]);

  // Same contract as the dimension tool: only a tool or guide-kind switch
  // implicitly resets the in-progress placement.
  useEffect(() => {
    guideSessionRef.current.clear();
  }, [activeTool, guideKind]);

  // ---- Vertex editing for the selected 3D vector annotation -------------------
  // The selected point/polyline/polygon/keypoints renders draggable vertex
  // handles (plus smaller edge-midpoint handles for insertion). Dragging snaps
  // to the GPU-picked cloud surface, falling back to a camera-parallel plane
  // through the vertex; right-clicking a vertex removes it (minimum counts
  // enforced). Commits happen once per gesture so undo stays one step.
  const vertexGroupRef = useRef<import('three').Group | null>(null);
  // Set after a vertex drag so the trailing click doesn't clear the selection.
  const suppressNextClickRef = useRef(false);
  // Pointer-down screen position, so a click that traveled (an orbit/pan drag)
  // can be told apart from a stationary click.
  const clickDownRef = useRef<{x: number; y: number} | null>(null);

  useEffect(() => {
    if (!isReady) return;
    const ctx = ctxRef.current;
    if (!ctx) return;
    let cancelled = false;
    (async () => {
      const THREE = await import('three');
      if (cancelled || !ctxRef.current) return;
      let group = vertexGroupRef.current;
      if (!group) {
        group = new THREE.Group();
        vertexGroupRef.current = group;
        scaledMarkerGroupsRef.current.add(group);
        ctx.scene.add(group);
      }
      clearGroup(group);
      const ann = annotations.find(
        a =>
          !a.isHidden &&
          selectedIds.includes(a.id) &&
          VECTOR_3D_TYPES.has(a.geometryType)
      );
      if (ann && onUpdateVector3D) {
        const verts = vectorVertices(ann.geometryType, ann.geometry);
        if (verts) {
          const r = Math.max(0.03, cloudRadius * 0.016);
          // 불투명 구는 클라우드를 가리고 시점 따라 뭉개졌다 — 흰 코어 +
          // 클래스색 액센트 링 스프라이트로 그린다. 스프라이트도 Raycaster
          // 대상이므로 드래그/우클릭 픽킹은 그대로 동작한다.
          const accent = annotationColor(ann.id, ann.classId, classes, colorMode);
          verts.forEach((v, i) => {
            const m = createPointMarker(THREE, {
              color: accent,
              radius: r,
              variant: 'vertex',
            });
            m.position.set(v[0], v[1], v[2]);
            // 병합해야 한다 — 통째로 대입하면 팩토리가 심어 둔 크기 정보
            // (markerWorldSize·markerVariant)까지 지워져, 이 핸들만 렌더 직전
            // 재계산에서 빠지고 확대할수록 계속 커진다.
            Object.assign(m.userData, {annId: ann.id, kind: 'vertex', index: i});
            group.add(m);
          });
          if (ann.geometryType === 'polyline_3d' || ann.geometryType === 'polygon_3d') {
            const closed = ann.geometryType === 'polygon_3d';
            const n = verts.length;
            const midCount = closed ? n : n - 1;
            for (let i = 0; i < midCount; i++) {
              const a = verts[i];
              const b = verts[(i + 1) % n];
              const m = createPointMarker(THREE, {
                color: 0xffffff,
                radius: r * 0.66,
                variant: 'midpoint',
              });
              m.material.opacity = 0.85;
              m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
              Object.assign(m.userData, {annId: ann.id, kind: 'mid', index: i});
              group.add(m);
            }
          }
        }
      }
      ctx.requestRedraw();
    })();
    return () => {
      cancelled = true;
    };
  }, [
    isReady,
    annotations,
    classes,
    colorMode,
    selectedIds,
    onUpdateVector3D,
    cloudRadius,
  ]);

  useEffect(() => {
    if (!isReady) return;
    const ctx = ctxRef.current;
    if (!ctx) return;
    if (activeTool !== 'select' || !onUpdateVector3D) return;
    const container = containerRef.current;
    if (!container) return;
    const dom = ctx.renderer.domElement;
    let THREE: typeof import('three') | null = null;
    let disposed = false;
    void import('three').then(m => {
      if (!disposed) THREE = m;
    });

    interface VertexDrag {
      annId: string;
      geometryType: string;
      geometry: unknown;
      index: number;
      sphere: import('three').Object3D;
      origin: Vec3Tuple;
      current: Vec3Tuple | null;
    }
    let drag: VertexDrag | null = null;

    const raycastVertex = (e: MouseEvent): import('three').Object3D | null => {
      const group = vertexGroupRef.current;
      if (!group || !THREE || group.children.length === 0) return null;
      syncScreenMarkersForPickingRef.current();
      const rect = dom.getBoundingClientRect();
      const mouse = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(mouse, ctx.camera);
      return raycaster.intersectObjects(group.children, false)[0]?.object ?? null;
    };

    const worldAtCursor = (
      e: PointerEvent,
      fallbackFrom: Vec3Tuple
    ): import('three').Vector3 | null => {
      if (!THREE) return null;
      const rect = dom.getBoundingClientRect();
      const picked = pickCloudPointAtRef.current(
        THREE,
        e.clientX - rect.left,
        e.clientY - rect.top,
        5
      );
      if (picked) return picked;
      // Camera-parallel plane through the vertex's original position.
      const normal = new THREE.Vector3();
      ctx.camera.getWorldDirection(normal);
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
        normal,
        new THREE.Vector3(fallbackFrom[0], fallbackFrom[1], fallbackFrom[2])
      );
      const mouse = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(mouse, ctx.camera);
      const out = new THREE.Vector3();
      return raycaster.ray.intersectPlane(plane, out) ? out : null;
    };

    const onMove = (e: PointerEvent) => {
      if (!drag) return;
      const p = worldAtCursor(e, drag.origin);
      if (!p) return;
      drag.current = [p.x, p.y, p.z];
      drag.sphere.position.copy(p);
      ctxRef.current?.requestRedraw();
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (ctxRef.current) ctxRef.current.controls.enabled = true;
      const d = drag;
      drag = null;
      if (!d || !d.current) return;
      suppressNextClickRef.current = true;
      const geometry = replaceVertex(d.geometryType, d.geometry, d.index, d.current);
      if (geometry) onUpdateVector3DRef.current?.(d.annId, geometry);
    };

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || !THREE || drag) return;
      const obj = raycastVertex(e);
      if (!obj) return;
      const data = obj.userData as {annId: string; kind: string; index: number};
      const ann = (annotationsRef.current ?? []).find(a => a.id === data.annId);
      if (!ann) return;
      e.preventDefault();
      e.stopPropagation();
      if (data.kind === 'mid') {
        // Insert a vertex at the midpoint; it becomes draggable right away.
        const pos: Vec3Tuple = [obj.position.x, obj.position.y, obj.position.z];
        const geometry = insertVertexAfter(
          ann.geometryType,
          ann.geometry,
          data.index,
          pos
        );
        if (geometry) onUpdateVector3DRef.current?.(ann.id, geometry);
        return;
      }
      const verts = vectorVertices(ann.geometryType, ann.geometry);
      if (!verts || !verts[data.index]) return;
      drag = {
        annId: ann.id,
        geometryType: ann.geometryType,
        geometry: ann.geometry,
        index: data.index,
        sphere: obj,
        origin: verts[data.index],
        current: null,
      };
      ctx.controls.enabled = false;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    };

    const onContextMenu = (e: MouseEvent) => {
      if (!THREE) return;
      const obj = raycastVertex(e);
      if (!obj) return;
      const data = obj.userData as {annId: string; kind: string; index: number};
      if (data.kind !== 'vertex') return;
      const ann = (annotationsRef.current ?? []).find(a => a.id === data.annId);
      if (!ann) return;
      // A keypoint joint cycles visible → occluded → absent, as in the 2D
      // editor: a skeleton's joints are a fixed named set (the class's preset),
      // so an unseen joint is marked, never deleted. Other vertex kinds
      // (polyline/polygon) are free-form and drop the vertex.
      const geometry =
        ann.geometryType === 'keypoints_3d'
          ? cycleNodeVisibilityAt(ann.geometry as Keypoints3DGeometry, data.index)
          : removeVertexAt(ann.geometryType, ann.geometry, data.index);
      if (!geometry) return;
      e.preventDefault();
      e.stopPropagation();
      onUpdateVector3DRef.current?.(ann.id, geometry);
    };

    container.addEventListener('pointerdown', onDown, true);
    container.addEventListener('contextmenu', onContextMenu, true);
    return () => {
      disposed = true;
      drag = null;
      container.removeEventListener('pointerdown', onDown, true);
      container.removeEventListener('contextmenu', onContextMenu, true);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (ctxRef.current) ctxRef.current.controls.enabled = true;
    };
  }, [isReady, activeTool, onUpdateVector3D]);

  // Cuboid tool. Two creation modes share one gesture:
  // - Hover: a ghost box (last-used size for the active class) follows the
  //   cursor — anchored on the picked cloud point (or the ground plane) with
  //   its bottom snapped to the estimated ground — and a plain click commits
  //   it, with the height auto-fitted to the points under the footprint.
  // - Drag: past a small screen-space threshold the gesture becomes a
  //   footprint drag (rubber-band preview); on release the box gets its
  //   height from the points inside the footprint.
  // Ground picking intersects the cursor ray with the *estimated ground*
  // plane (not the cloud-center plane), keeping the grazing-angle and
  // distance guards. Esc cancels an in-progress drag.
  useEffect(() => {
    if (!isReady) return;
    const ctx = ctxRef.current;
    if (!ctx) return;
    if (activeTool !== 'cuboid') return;
    const dom = ctx.renderer.domElement;
    const isZUp = upAxis === 'z';
    const upAxisName: 'y' | 'z' = isZUp ? 'z' : 'y';

    let THREE: typeof import('three') | null = null;
    let disposed = false;
    // Preload three so pointer handlers stay synchronous (rAF-friendly).
    void import('three').then(mod => {
      if (!disposed) THREE = mod;
    });

    let pointerDown = false;
    let dragging = false;
    let downXY: {x: number; y: number} | null = null;
    let startPt: import('three').Vector3 | null = null;
    let previewGroup: import('three').Group | null = null;
    let ghostGroup: import('three').Group | null = null;
    let ghostPos: [number, number, number] | null = null;
    let ghostDims: [number, number, number] | null = null;
    let rafPending = false;
    let lastHover: PointerEvent | null = null;
    const CLICK_PX = 4;

    const groundHeight = () => getGroundHeightRef.current(upAxisName);
    const cloudPositions = () =>
      pointsRef.current?.geometry.attributes['position']?.array as
        Float32Array | undefined;

    // Intersect the cursor ray with the ground plane, rejecting grazing rays
    // (hit point flies off) and hits far outside the cloud.
    const groundPick = (e: PointerEvent): import('three').Vector3 | null => {
      if (!THREE || !ctxRef.current) return null;
      const rect = dom.getBoundingClientRect();
      const mouse = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(mouse, ctxRef.current.camera);
      const normal = isZUp ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
      // Reject rays within ~3° of parallel to the plane.
      if (Math.abs(raycaster.ray.direction.dot(normal)) < 0.05) return null;
      const c = cloudCenterRef.current;
      const plane = new THREE.Plane(normal, -groundHeight());
      const point = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(plane, point)) return null;
      const dist = isZUp
        ? Math.hypot(point.x - c.x, point.y - c.y)
        : Math.hypot(point.x - c.x, point.z - c.z);
      if (dist > cloudRadiusRef.current * 4) return null;
      return point;
    };

    /** Canvas-local cursor position, the coordinate space the snap resolver uses. */
    const localXY = (e: PointerEvent) => {
      const rect = dom.getBoundingClientRect();
      return {x: e.clientX - rect.left, y: e.clientY - rect.top};
    };

    /**
     * Ghost anchor: the shared placement resolver (object/guide snap > cloud
     * pick > ground plane, per the snap settings) with the tool's own ground
     * pick as the last resort. The candidate rides along so the caller can
     * show the snap marker — the box only borrows the anchor's horizontal
     * position, but the marker still tells the user what it locked onto.
     */
    const anchorAt = (
      e: PointerEvent
    ): {point: import('three').Vector3; candidate: SnapCandidate | null} | null => {
      if (!THREE) return null;
      const {x, y} = localXY(e);
      const candidate = resolvePlacementCandidateRef.current(THREE, x, y);
      if (candidate) {
        return {point: new THREE.Vector3(...candidate.position), candidate};
      }
      const fallback = groundPick(e);
      return fallback ? {point: fallback, candidate: null} : null;
    };

    /**
     * Footprint corner: object/guide snap first, else the ground plane. The
     * cloud pick is deliberately skipped here — a footprint is drawn on the
     * floor, and chasing the surface under the cursor would make the rubber
     * band jitter with every point it grazes.
     */
    const cornerAt = (
      e: PointerEvent
    ): {point: import('three').Vector3; candidate: SnapCandidate | null} | null => {
      if (!THREE) return null;
      const {x, y} = localXY(e);
      const snapped = resolveSnapRef.current(x, y);
      if (snapped) {
        return {point: new THREE.Vector3(...snapped.position), candidate: snapped};
      }
      const fallback = groundPick(e);
      return fallback ? {point: fallback, candidate: null} : null;
    };

    // Last committed size per class → ghost default (localStorage).
    const ghostSize = (): [number, number, number] => {
      const classId = activeClassIdRef.current;
      if (classId) {
        try {
          const saved = JSON.parse(
            window.localStorage.getItem(cuboidSizeKey(classId)) ?? ''
          );
          if (
            Array.isArray(saved) &&
            saved.length === 3 &&
            saved.every(n => typeof n === 'number' && n > 0)
          ) {
            return saved as [number, number, number];
          }
        } catch {
          // fall through to the default size
        }
      }
      const s = Math.max(0.2, cloudRadiusRef.current * 0.08);
      return isZUp ? [s, s, defaultCuboidHeight] : [s, defaultCuboidHeight, s];
    };
    const rememberSize = (dims: [number, number, number]) => {
      const classId = activeClassIdRef.current;
      if (classId) {
        window.localStorage.setItem(cuboidSizeKey(classId), JSON.stringify(dims));
      }
    };

    /** Center position for `dims` whose bottom sits on the ground at (h1, h2). */
    const bottomOnGround = (
      hx: number,
      hOther: number,
      dims: [number, number, number]
    ): [number, number, number] => {
      const g = groundHeight();
      return isZUp ? [hx, hOther, g + dims[2] / 2] : [hx, g + dims[1] / 2, hOther];
    };

    /** Wireframe (+ faint fill for the ghost) box preview in a group. */
    const drawBox = (
      group: import('three').Group,
      position: [number, number, number],
      dimensions: [number, number, number],
      ghost: boolean
    ) => {
      if (!THREE || !ctxRef.current) return;
      clearGroup(group);
      const geo = new THREE.BoxGeometry(...dimensions);
      const edges = new THREE.EdgesGeometry(geo);
      const color = new THREE.Color(
        classColor(classesRef.current, activeClassIdRef.current ?? '')
      );
      const line = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({color}));
      line.position.set(...position);
      group.add(line);
      if (ghost) {
        const fill = new THREE.Mesh(
          geo.clone(),
          new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.08,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        fill.position.set(...position);
        group.add(fill);
      }
      geo.dispose();
      ctxRef.current.requestRedraw();
    };

    const removeGhost = () => {
      if (ghostGroup) {
        clearGroup(ghostGroup);
        ctxRef.current?.scene.remove(ghostGroup);
        ghostGroup = null;
      }
      ghostPos = null;
      ghostDims = null;
      ctxRef.current?.requestRedraw();
    };

    const removePreview = () => {
      if (previewGroup) {
        clearGroup(previewGroup);
        ctxRef.current?.scene.remove(previewGroup);
        previewGroup = null;
      }
      ctxRef.current?.requestRedraw();
    };

    // Ghost placement: picked cloud point (horizontal anchor) or ground plane.
    const updateGhost = (e: PointerEvent) => {
      if (!THREE || !ctxRef.current) return;
      if (!onAddCuboid || !activeClassIdRef.current) {
        removeGhost();
        return;
      }
      const hit = anchorAt(e);
      if (!hit) {
        removeGhost();
        clearSnapMarkerRef.current();
        return;
      }
      drawSnapMarkerRef.current(THREE, hit.candidate);
      const anchor = hit.point;
      const dims = ghostSize();
      const position = bottomOnGround(anchor.x, isZUp ? anchor.y : anchor.z, dims);
      ghostPos = position;
      ghostDims = dims;
      if (!ghostGroup) {
        ghostGroup = new THREE.Group();
        ctxRef.current.scene.add(ghostGroup);
      }
      drawBox(ghostGroup, position, dims, true);
    };

    /** Footprint of two ground corners → dims/position (stats only on commit). */
    const boxFrom = (
      a: import('three').Vector3,
      b: import('three').Vector3,
      withStats: boolean
    ) => {
      const g = groundHeight();
      const minX = Math.min(a.x, b.x);
      const maxX = Math.max(a.x, b.x);
      const o0 = isZUp ? a.y : a.z;
      const o1 = isZUp ? b.y : b.z;
      const minO = Math.min(o0, o1);
      const maxO = Math.max(o0, o1);
      let h = defaultCuboidHeight;
      if (withStats) {
        const posArr = cloudPositions();
        if (posArr) {
          const stats = footprintStats(posArr, upAxisName, minX, maxX, minO, maxO);
          if (stats.count >= 5 && stats.maxUp !== undefined) {
            h = Math.max(0.1, stats.maxUp - g);
          }
        }
      }
      const dims: [number, number, number] = isZUp
        ? [Math.max(0.001, maxX - minX), Math.max(0.001, maxO - minO), h]
        : [Math.max(0.001, maxX - minX), h, Math.max(0.001, maxO - minO)];
      const position = bottomOnGround((minX + maxX) / 2, (minO + maxO) / 2, dims);
      return {span0: maxX - minX, span1: maxO - minO, dimensions: dims, position};
    };

    // Click commit: place the ghost at its remembered/default size as-is.
    // No footprint height auto-fit — a plain click keeps the class default
    // dimensions (incl. depth) the user set via "set as default size". Use the
    // "fit to points" action afterwards to snap height to the actual footprint.
    const commitGhost = () => {
      if (!ghostPos || !ghostDims || !onAddCuboid || !activeClassIdRef.current) return;
      const dims: [number, number, number] = [...ghostDims];
      const position: [number, number, number] = [...ghostPos];
      onAddCuboid(
        {position, dimensions: dims, rotation: [0, 0, 0]},
        activeClassIdRef.current
      );
      rememberSize(dims);
    };

    const onHoverMove = (e: PointerEvent) => {
      if (pointerDown) return;
      lastHover = e;
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        if (disposed || pointerDown || !lastHover) return;
        updateGhost(lastHover);
      });
    };

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      if (segModeRef.current !== 'off') return;
      if (!onAddCuboid || !activeClassIdRef.current) return;
      if (!THREE || !ctxRef.current) return;
      e.preventDefault();
      pointerDown = true;
      dragging = false;
      downXY = {x: e.clientX, y: e.clientY};
      startPt = cornerAt(e)?.point ?? null;
      ctxRef.current.controls.enabled = false;
      try {
        dom.setPointerCapture(e.pointerId);
      } catch {
        // capture is best-effort
      }
    };

    const onMove = (e: PointerEvent) => {
      if (!pointerDown) {
        onHoverMove(e);
        return;
      }
      if (!dragging && downXY) {
        const moved = Math.hypot(e.clientX - downXY.x, e.clientY - downXY.y);
        if (moved > CLICK_PX && startPt) {
          dragging = true;
          removeGhost();
        }
      }
      if (!dragging || !startPt) return;
      const hit = cornerAt(e);
      if (!hit) return;
      if (THREE) drawSnapMarkerRef.current(THREE, hit.candidate);
      const p = hit.point;
      if (!previewGroup && THREE && ctxRef.current) {
        previewGroup = new THREE.Group();
        ctxRef.current.scene.add(previewGroup);
      }
      if (previewGroup) {
        const {dimensions, position} = boxFrom(startPt, p, false);
        drawBox(previewGroup, position, dimensions, false);
      }
    };

    const onUp = (e: PointerEvent) => {
      if (!pointerDown) return;
      pointerDown = false;
      try {
        dom.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (ctxRef.current) ctxRef.current.controls.enabled = true;
      const wasDragging = dragging;
      dragging = false;
      const a = startPt;
      startPt = null;
      removePreview();
      if (!onAddCuboid || !activeClassIdRef.current) return;
      if (!wasDragging) {
        commitGhost();
        return;
      }
      if (!a) return;
      const p = cornerAt(e)?.point;
      if (!p) return;
      const {span0, span1, dimensions, position} = boxFrom(a, p, true);
      // A near-zero drag is a stray tap, not a box — ignore it.
      const minSpan = Math.max(0.05, cloudRadiusRef.current * 0.01);
      if (span0 < minSpan || span1 < minSpan) return;
      onAddCuboid(
        {position, dimensions, rotation: [0, 0, 0]},
        activeClassIdRef.current
      );
      rememberSize(dimensions);
    };

    const onLeave = () => {
      if (pointerDown) return;
      removeGhost();
      clearSnapMarkerRef.current();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Cancel an in-progress drag without creating a box.
      pointerDown = false;
      dragging = false;
      startPt = null;
      removePreview();
      if (ctxRef.current) ctxRef.current.controls.enabled = true;
    };

    dom.addEventListener('pointerdown', onDown);
    dom.addEventListener('pointermove', onMove);
    dom.addEventListener('pointerup', onUp);
    dom.addEventListener('pointercancel', onUp);
    dom.addEventListener('pointerleave', onLeave);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      disposed = true;
      dom.removeEventListener('pointerdown', onDown);
      dom.removeEventListener('pointermove', onMove);
      dom.removeEventListener('pointerup', onUp);
      dom.removeEventListener('pointercancel', onUp);
      dom.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('keydown', onKeyDown);
      removePreview();
      removeGhost();
      clearSnapMarkerRef.current();
      if (ctxRef.current) ctxRef.current.controls.enabled = true;
    };
  }, [isReady, activeTool, onAddCuboid, defaultCuboidHeight, upAxis]);

  // ---- Ortho-view (BEV) cuboid focus, selection, creation, and editing --------

  // Auto-focus the ortho views on the newly selected cuboid; back to the whole
  // cloud on deselect. Keyed by the selected id so ordinary geometry edits
  // don't re-zoom mid-drag.
  const lastOrthoFocusRef = useRef('');
  useEffect(() => {
    if (!isReady || !showOrthoViews) return;
    const ctx = ctxRef.current;
    if (!ctx || ctx.orthoViews.length === 0) return;
    const ann = annotations.find(
      a => a.geometryType === 'cuboid' && selectedIds.includes(a.id)
    );
    const key = ann ? ann.id : '';
    if (lastOrthoFocusRef.current === key) return;
    lastOrthoFocusRef.current = key;
    if (ann) {
      const g = ann.geometry as CuboidGeometry;
      const radius = Math.max(
        0.5,
        (Math.hypot(g.dimensions[0], g.dimensions[1], g.dimensions[2]) / 2) * 1.6
      );
      const center = {x: g.position[0], y: g.position[1], z: g.position[2]};
      for (const v of ctx.orthoViews) {
        fitOrthoCamera(v, center, radius, upAxisRef.current);
      }
    } else {
      for (const v of ctx.orthoViews) {
        fitOrthoCamera(
          v,
          cloudCenterRef.current,
          cloudRadiusRef.current,
          upAxisRef.current
        );
      }
    }
    ctx.requestRedraw();
  }, [isReady, showOrthoViews, selectedIds, annotations]);

  // Ortho-view interaction: click-select, BEV footprint creation with the
  // cuboid tool, and body-drag move of the selected box. Resize/rotate goes
  // through the per-view TransformControls gizmo (effect above), so the
  // overlay only draws the outline and the creation rubber band. Gestures
  // preview on the per-view 2D overlays and commit once on release, so undo
  // stays one step per gesture. Capture-phase pointerdown steals the gesture
  // from OrbitControls pan only when the box body is hit and no gizmo axis
  // is hovered.
  useEffect(() => {
    if (!isReady || !showOrthoViews) return;
    const ctx = ctxRef.current;
    if (!ctx || ctx.orthoViews.length === 0) return;
    let THREE: typeof import('three') | null = null;
    let disposed = false;
    void import('three').then(m => {
      if (disposed) return;
      THREE = m;
      draw();
    });

    const isZ = upAxis === 'z';
    const upAxisName: 'y' | 'z' = isZ ? 'z' : 'y';
    const upIdx = isZ ? 2 : 1;

    const overlays: Partial<Record<OrthoAxis, HTMLCanvasElement>> = {};
    if (orthoOverlayTopRef.current) overlays.top = orthoOverlayTopRef.current;
    if (orthoOverlayFrontRef.current) overlays.front = orthoOverlayFrontRef.current;
    if (orthoOverlaySideRef.current) overlays.side = orthoOverlaySideRef.current;

    interface DragState {
      view: OrthoView;
      mode: 'move' | 'create';
      annId: string | null;
      startWorld: import('three').Vector3;
      startGeom: CuboidGeometry | null;
      /** Live working geometry for the overlay preview. */
      geom: CuboidGeometry | null;
      /** Creation rubber-band end point (world, in-plane). */
      createEnd?: import('three').Vector3;
      downX: number;
      downY: number;
      moved: boolean;
    }
    let drag: DragState | null = null;
    // Suppresses the click-select that follows a completed drag.
    let suppressClick = false;

    const viewSize = (view: OrthoView) => ({
      w: view.container.clientWidth || 1,
      h: view.container.clientHeight || 1,
    });
    const toScreen = (
      view: OrthoView,
      x: number,
      y: number,
      z: number
    ): [number, number] => {
      const v = new THREE!.Vector3(x, y, z).project(view.camera);
      const {w, h} = viewSize(view);
      return [(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h];
    };
    const toWorld = (view: OrthoView, sx: number, sy: number) => {
      const {w, h} = viewSize(view);
      const v = new THREE!.Vector3((sx / w) * 2 - 1, -(sy / h) * 2 + 1, 0);
      v.unproject(view.camera);
      return v;
    };
    /** World axis (0/1/2) the view looks along — its coordinate is not editable. */
    const viewAxisOf = (view: OrthoView): 0 | 1 | 2 => {
      const dir = new THREE!.Vector3();
      view.camera.getWorldDirection(dir);
      const ax = Math.abs(dir.x);
      const ay = Math.abs(dir.y);
      const az = Math.abs(dir.z);
      return ax > ay && ax > az ? 0 : ay > az ? 1 : 2;
    };

    const yawOf = (g: CuboidGeometry) => (isZ ? g.rotation[2] : g.rotation[1]);
    /** Horizontal (ground-plane) coords of a world point: [x, z] Y-up / [x, y] Z-up. */
    const horiz = (x: number, y: number, z: number): [number, number] =>
      isZ ? [x, y] : [x, z];
    /** The 4 footprint corners (world horizontal coords), yaw-aware. */
    const footprintCorners = (g: CuboidGeometry): Array<[number, number]> => {
      const yaw = yawOf(g);
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const [c0, c1] = horiz(g.position[0], g.position[1], g.position[2]);
      const h0 = g.dimensions[0] / 2;
      const h1 = (isZ ? g.dimensions[1] : g.dimensions[2]) / 2;
      const out: Array<[number, number]> = [];
      for (const [s0, s1] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        const l0 = s0 * h0;
        const l1 = s1 * h1;
        // World offset = R(+yaw) · local. Y-up maps local (x, z) with
        // wx = cos·lx + sin·lz, wz = -sin·lx + cos·lz; Z-up maps (x, y) with
        // wx = cos·lx - sin·ly, wy = sin·lx + cos·ly.
        out.push(
          isZ
            ? [c0 + cos * l0 - sin * l1, c1 + sin * l0 + cos * l1]
            : [c0 + cos * l0 + sin * l1, c1 - sin * l0 + cos * l1]
        );
      }
      return out;
    };
    /** World point from horizontal coords at the given up coordinate. */
    const fromHoriz = (h: [number, number], up: number): [number, number, number] =>
      isZ ? [h[0], h[1], up] : [h[0], up, h[1]];
    const upOf = (g: CuboidGeometry) => g.position[upIdx];

    /** Screen positions of the footprint corners in the Top view. */
    const topCornerScreens = (view: OrthoView, g: CuboidGeometry) =>
      footprintCorners(g).map(c => {
        const [x, y, z] = fromHoriz(c, upOf(g));
        return toScreen(view, x, y, z);
      });
    /** Screen AABB of the box in a Front/Side view. */
    const sideRect = (view: OrthoView, g: CuboidGeometry) => {
      const yaw = yawOf(g);
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      const [dx, dy, dz] = g.dimensions;
      for (const s0 of [-0.5, 0.5]) {
        for (const s1 of [-0.5, 0.5]) {
          for (const s2 of [-0.5, 0.5]) {
            const l0 = s0 * dx;
            const l1 = s1 * dy;
            const l2 = s2 * dz;
            let wx: number;
            let wy: number;
            let wz: number;
            if (isZ) {
              wx = g.position[0] + cos * l0 - sin * l1;
              wy = g.position[1] + sin * l0 + cos * l1;
              wz = g.position[2] + l2;
            } else {
              wx = g.position[0] + cos * l0 + sin * l2;
              wy = g.position[1] + l1;
              wz = g.position[2] - sin * l0 + cos * l2;
            }
            const [sx, sy] = toScreen(view, wx, wy, wz);
            if (sx < minX) minX = sx;
            if (sx > maxX) maxX = sx;
            if (sy < minY) minY = sy;
            if (sy > maxY) maxY = sy;
          }
        }
      }
      return {minX, minY, maxX, maxY};
    };

    const draw = () => {
      if (!THREE) return;
      const ann = selectedCuboid();
      for (const view of ctx.orthoViews) {
        const canvas = overlays[view.axis];
        if (!canvas) continue;
        const {w, h} = viewSize(view);
        if (canvas.width !== w) canvas.width = w;
        if (canvas.height !== h) canvas.height = h;
        const g2 = canvas.getContext('2d');
        if (!g2) continue;
        g2.clearRect(0, 0, w, h);
        // Creation rubber band on the Top view.
        if (drag?.mode === 'create' && drag.view === view && drag.createEnd) {
          const a = drag.startWorld;
          const b = drag.createEnd;
          const [ax, ay] = toScreen(view, a.x, a.y, a.z);
          const [bx, by] = toScreen(view, b.x, b.y, b.z);
          g2.strokeStyle = 'rgba(255,255,255,0.95)';
          g2.fillStyle = 'rgba(99,102,241,0.15)';
          g2.lineWidth = 1.5;
          g2.beginPath();
          g2.rect(
            Math.min(ax, bx),
            Math.min(ay, by),
            Math.abs(bx - ax),
            Math.abs(by - ay)
          );
          g2.fill();
          g2.stroke();
        }
        if (!ann) continue;
        const geom =
          drag && drag.annId === ann.id && drag.geom
            ? drag.geom
            : (ann.geometry as CuboidGeometry);
        const color = annotationColor(
          ann.id,
          ann.classId,
          classesRef.current,
          colorModeRef.current
        );
        g2.strokeStyle = color;
        g2.lineWidth = 1.5;
        if (view.axis === 'top') {
          const pts = topCornerScreens(view, geom);
          g2.beginPath();
          g2.moveTo(pts[0][0], pts[0][1]);
          for (let i = 1; i < pts.length; i++) g2.lineTo(pts[i][0], pts[i][1]);
          g2.closePath();
          g2.stroke();
        } else {
          const r = sideRect(view, geom);
          g2.strokeRect(r.minX, r.minY, r.maxX - r.minX, r.maxY - r.minY);
        }
      }
    };

    const hitTest = (view: OrthoView, sx: number, sy: number): DragState | null => {
      if (!THREE) return null;
      const start = toWorld(view, sx, sy);
      const base: Omit<DragState, 'mode' | 'annId' | 'startGeom' | 'geom'> = {
        view,
        startWorld: start,
        downX: sx,
        downY: sy,
        moved: false,
      };
      const ann = selectedCuboid();
      if (ann) {
        const geom = ann.geometry as CuboidGeometry;
        if (view.axis === 'top') {
          if (pointInPolygon(sx, sy, topCornerScreens(view, geom))) {
            return {...base, mode: 'move', annId: ann.id, startGeom: geom, geom};
          }
        } else {
          const r = sideRect(view, geom);
          if (sx >= r.minX && sx <= r.maxX && sy >= r.minY && sy <= r.maxY) {
            return {...base, mode: 'move', annId: ann.id, startGeom: geom, geom};
          }
        }
      }
      if (
        view.axis === 'top' &&
        activeTool === 'cuboid' &&
        onAddCuboid &&
        activeClassIdRef.current
      ) {
        return {...base, mode: 'create', annId: null, startGeom: null, geom: null};
      }
      return null;
    };

    const applyDrag = (e: PointerEvent) => {
      if (!drag || !THREE) return;
      const rect = drag.view.container.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      if (Math.hypot(sx - drag.downX, sy - drag.downY) > 2) drag.moved = true;
      const p = toWorld(drag.view, sx, sy);
      if (drag.mode === 'create') {
        drag.createEnd = p;
        draw();
        return;
      }
      const g = drag.startGeom;
      if (!g) return;
      if (drag.mode === 'move') {
        const delta = p.clone().sub(drag.startWorld);
        delta.setComponent(viewAxisOf(drag.view), 0);
        drag.geom = {
          ...g,
          position: [
            g.position[0] + delta.x,
            g.position[1] + delta.y,
            g.position[2] + delta.z,
          ],
        };
      }
      draw();
    };

    const finishDrag = () => {
      if (!drag || !THREE) return;
      const d = drag;
      drag = null;
      suppressClick = d.moved;
      if (d.mode === 'create') {
        if (d.createEnd && d.moved && onAddCuboid && activeClassIdRef.current) {
          const a = horiz(d.startWorld.x, d.startWorld.y, d.startWorld.z);
          const b = horiz(d.createEnd.x, d.createEnd.y, d.createEnd.z);
          const min0 = Math.min(a[0], b[0]);
          const max0 = Math.max(a[0], b[0]);
          const min1 = Math.min(a[1], b[1]);
          const max1 = Math.max(a[1], b[1]);
          const minSpan = Math.max(0.05, cloudRadiusRef.current * 0.01);
          if (max0 - min0 >= minSpan && max1 - min1 >= minSpan) {
            const ground = getGroundHeightRef.current(upAxisName);
            let height = defaultCuboidHeight;
            const posArr = pointsRef.current?.geometry.attributes['position']?.array as
              Float32Array | undefined;
            if (posArr) {
              const stats = footprintStats(posArr, upAxisName, min0, max0, min1, max1);
              if (stats.count >= 5 && stats.maxUp !== undefined) {
                height = Math.max(0.1, stats.maxUp - ground);
              }
            }
            const dims: [number, number, number] = isZ
              ? [max0 - min0, max1 - min1, height]
              : [max0 - min0, height, max1 - min1];
            const position = fromHoriz(
              [(min0 + max0) / 2, (min1 + max1) / 2],
              ground + height / 2
            );
            onAddCuboid(
              {position, dimensions: dims, rotation: [0, 0, 0]},
              activeClassIdRef.current
            );
          }
        }
      } else if (d.annId && d.geom && d.moved) {
        onUpdateCuboidRef.current?.(d.annId, d.geom);
      }
      draw();
    };

    const cleanups: Array<() => void> = [];
    const onWindowMove = (e: PointerEvent) => applyDrag(e);
    const onWindowUp = () => {
      if (!drag) return;
      finishDrag();
      window.removeEventListener('pointermove', onWindowMove);
      window.removeEventListener('pointerup', onWindowUp);
    };

    for (const view of ctx.orthoViews) {
      const el = view.container;
      const onDown = (e: PointerEvent) => {
        if (e.button !== 0 || !THREE || drag) return;
        // The segmentation lasso/rect owns the pointer in every view while
        // active; let its handler (registered later) take the gesture.
        if (segModeRef.current !== 'off') return;
        // The per-view transform gizmo wins while the pointer hovers one of
        // its axes — stealing here would make the gizmo unclickable.
        if (orthoGizmosRef.current[view.axis]?.axis) return;
        const rect = el.getBoundingClientRect();
        const hit = hitTest(view, e.clientX - rect.left, e.clientY - rect.top);
        if (!hit) return;
        // Steal the gesture from OrbitControls pan.
        e.preventDefault();
        e.stopPropagation();
        drag = hit;
        window.addEventListener('pointermove', onWindowMove);
        window.addEventListener('pointerup', onWindowUp);
      };
      const onClick = (e: MouseEvent) => {
        if (!THREE || !onSelect) return;
        if (segModeRef.current !== 'off') return;
        // A gizmo drag in any ortho view ends with a trailing click.
        if (orthoGizmoClickGuardRef.current) {
          orthoGizmoClickGuardRef.current = false;
          return;
        }
        if (suppressClick) {
          suppressClick = false;
          return;
        }
        const rect = el.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        // Hit-test every cuboid footprint/rect in this view, topmost last.
        let picked: string | null = null;
        for (const a of annotationsRef.current ?? []) {
          if (a.geometryType !== 'cuboid' || a.isHidden) continue;
          const geom = a.geometry as CuboidGeometry;
          if (view.axis === 'top') {
            if (pointInPolygon(sx, sy, topCornerScreens(view, geom))) picked = a.id;
          } else {
            const r = sideRect(view, geom);
            if (sx >= r.minX && sx <= r.maxX && sy >= r.minY && sy <= r.maxY) {
              picked = a.id;
            }
          }
        }
        if (picked) {
          onSelect(
            picked,
            e.shiftKey ? 'add' : e.ctrlKey || e.metaKey ? 'toggle' : 'replace'
          );
        }
      };
      el.addEventListener('pointerdown', onDown, true);
      el.addEventListener('click', onClick);
      const controlsWithEvents = view.controls as unknown as {
        addEventListener?: (name: string, fn: () => void) => void;
        removeEventListener?: (name: string, fn: () => void) => void;
      };
      const onCamChange = () => draw();
      controlsWithEvents.addEventListener?.('change', onCamChange);
      cleanups.push(() => {
        el.removeEventListener('pointerdown', onDown, true);
        el.removeEventListener('click', onClick);
        controlsWithEvents.removeEventListener?.('change', onCamChange);
      });
    }

    draw();
    return () => {
      disposed = true;
      drag = null;
      window.removeEventListener('pointermove', onWindowMove);
      window.removeEventListener('pointerup', onWindowUp);
      for (const fn of cleanups) fn();
      for (const canvas of Object.values(overlays)) {
        const g2 = canvas?.getContext('2d');
        if (g2 && canvas) g2.clearRect(0, 0, canvas.width, canvas.height);
      }
    };
  }, [
    isReady,
    showOrthoViews,
    annotations,
    selectedIds,
    activeTool,
    upAxis,
    colorMode,
    onAddCuboid,
    onSelect,
    defaultCuboidHeight,
    orthoRows,
    orthoWidth,
  ]);

  // Segmentation lasso/rect drawing inside the ortho (top/front/side) mini-views.
  // Mirrors the main-canvas pointer flow (2554+) but projects through each
  // ortho camera. Left-drag traces the region (Shift = erase), pointer-up runs
  // the same applyPolygonSelection against that view's camera + picking pass.
  // Registered after the cuboid handlers so, in capture phase, the cuboid
  // onDown (which bails while a seg tool is active) runs first and this one
  // then claims the gesture.
  useEffect(() => {
    if (!isReady) return;
    const ctx = ctxRef.current;
    if (!ctx || ctx.orthoViews.length === 0) return;
    let THREE: typeof import('three') | null = null;
    let disposed = false;
    void import('three').then(m => {
      if (!disposed) THREE = m;
    });

    const overlays = orthoSegOverlaysRef.current;
    let gesture: {
      view: OrthoView;
      start: {x: number; y: number};
      poly: number[][];
    } | null = null;

    const localXY = (view: OrthoView, e: PointerEvent): [number, number] => {
      const rect = view.container.getBoundingClientRect();
      return [e.clientX - rect.left, e.clientY - rect.top];
    };

    // Redraw the in-progress outline, clearing every view's seg overlay first.
    const drawGesture = () => {
      for (const view of ctx.orthoViews) {
        const canvas = overlays[view.axis];
        if (!canvas) continue;
        const w = view.container.clientWidth || 1;
        const h = view.container.clientHeight || 1;
        if (canvas.width !== w) canvas.width = w;
        if (canvas.height !== h) canvas.height = h;
        const g = canvas.getContext('2d');
        if (!g) continue;
        g.clearRect(0, 0, w, h);
        if (!gesture || gesture.view !== view) continue;
        const poly = gesture.poly;
        if (poly.length < 2) continue;
        g.lineWidth = 1.5;
        g.strokeStyle = 'rgba(255,255,255,0.95)';
        g.fillStyle = 'rgba(99,102,241,0.15)';
        g.beginPath();
        g.moveTo(poly[0][0], poly[0][1]);
        for (let i = 1; i < poly.length; i++) g.lineTo(poly[i][0], poly[i][1]);
        g.closePath();
        g.fill();
        g.stroke();
      }
    };

    const onMove = (e: PointerEvent) => {
      if (!gesture) return;
      const [x, y] = localXY(gesture.view, e);
      const s = gesture.start;
      if (segModeRef.current === 'rect') {
        gesture.poly = [
          [s.x, s.y],
          [x, s.y],
          [x, y],
          [s.x, y],
        ];
      } else {
        gesture.poly.push([x, y]);
      }
      drawGesture();
    };

    const endGesture = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    const onUp = () => {
      if (!gesture) return;
      const g = gesture;
      gesture = null;
      endGesture();
      if (g.view.controls) g.view.controls.enabled = true;
      const poly = g.poly.slice();
      drawGesture();
      if (poly.length >= 3 && THREE) {
        const view = g.view;
        void applyPolygonSelection(poly, {
          camera: view.camera,
          width: view.container.clientWidth || 1,
          height: view.container.clientHeight || 1,
          readPicking: (T, x, y, w, h) =>
            readPickingRectForRef.current(
              T,
              view.renderer,
              view.camera,
              view.container.clientWidth || 1,
              view.container.clientHeight || 1,
              x,
              y,
              w,
              h
            ),
        });
      }
    };

    const cleanups: Array<() => void> = [];
    for (const view of ctx.orthoViews) {
      const el = view.container;
      const onDown = (e: PointerEvent) => {
        if (segModeRef.current === 'off' || e.button !== 0 || gesture) return;
        // Steal the left-drag from OrbitControls pan (capture-phase + stop).
        e.preventDefault();
        e.stopPropagation();
        // Shift held at gesture start erases instead of painting (shared flag).
        segEraseRef.current = e.shiftKey;
        if (view.controls) view.controls.enabled = false;
        const [x, y] = localXY(view, e);
        gesture = {view, start: {x, y}, poly: [[x, y]]};
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
        drawGesture();
      };
      el.addEventListener('pointerdown', onDown, true);
      cleanups.push(() => el.removeEventListener('pointerdown', onDown, true));
    }

    return () => {
      disposed = true;
      if (gesture?.view.controls) gesture.view.controls.enabled = true;
      gesture = null;
      endGesture();
      for (const fn of cleanups) fn();
      for (const view of ctx.orthoViews) {
        const canvas = overlays[view.axis];
        const g = canvas?.getContext('2d');
        if (g && canvas) g.clearRect(0, 0, canvas.width, canvas.height);
      }
    };
  }, [isReady, showOrthoViews, applyPolygonSelection]);

  // Click handler: select tool forwards the top-most cuboid hit (or null) to
  // onSelect; 3D vector tools append/commit vertices.
  useEffect(() => {
    if (!isReady) return;
    const ctx = ctxRef.current;
    if (!ctx) return;
    const dom = ctx.renderer.domElement;

    const handleClick = async (e: MouseEvent) => {
      if (!ctxRef.current) return;
      // A finished vertex drag emits a trailing click — swallow it so the
      // selection survives.
      if (suppressNextClickRef.current) {
        suppressNextClickRef.current = false;
        return;
      }
      // Segmentation drawing owns the pointer while active.
      if (segModeRef.current !== 'off') return;
      // Ignore the trailing click of an orbit/pan drag: if the pointer
      // traveled since it went down, this wasn't a deliberate pick — without
      // this every orbit would add a vertex or clear the selection.
      const down = clickDownRef.current;
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) {
        return;
      }
      const THREE = await import('three');
      const rect = dom.getBoundingClientRect();
      const mouse = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(mouse, ctxRef.current.camera);
      raycaster.params.Line = {threshold: 0.1};

      // Texture-registration pick mode: report the world point under the cursor
      // (GPU-picked, occlusion-aware) and consume the click — no tool action.
      if (pickWorldModeRef.current) {
        const hit = pickCloudPointAtRef.current(
          THREE,
          e.clientX - rect.left,
          e.clientY - rect.top
        );
        if (hit) {
          onPickWorldPointRef.current?.([hit.x, hit.y, hit.z]);
        } else {
          showPickMiss();
        }
        return;
      }

      // The cuboid tool owns the pointer through a dedicated drag handler;
      // bail here so a trailing click can't also fall through to selection.
      if (activeTool === 'cuboid') return;

      // 3D vector tools: each click takes whatever the shared placement
      // resolver picks — object/guide snap first, then the GPU cloud pick,
      // then the ground plane, all gated by the snap settings — so a vertex
      // lands on a box corner or a guide line exactly like a dimension point
      // does. The result either commits (point) or appends a vertex to the
      // in-progress polyline/polygon/keypoint set.
      const pickCloudPoint = (): import('three').Vector3 | null => {
        const snapped = resolvePlacementCandidateRef.current(
          THREE,
          e.clientX - rect.left,
          e.clientY - rect.top
        );
        if (snapped) return new THREE.Vector3(...snapped.position);
        if (pointsRef.current) {
          // A loaded cloud with nothing under the cursor is a miss, not a
          // reason to guess: no silent ground-plane fallback that used to
          // drop vertices at surprising depths.
          return null;
        }
        // No cloud loaded yet: fall back to the up-axis ground plane so the
        // tools stay usable on an empty scene.
        const isZUpPick = upAxisRef.current === 'z';
        const c = cloudCenterRef.current;
        const plane = new THREE.Plane(
          isZUpPick ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0),
          -(isZUpPick ? c.z : c.y)
        );
        const p = new THREE.Vector3();
        return raycaster.ray.intersectPlane(plane, p) ? p : null;
      };

      // Comment tool: anchor a review pin on the cloud point under the cursor.
      // Unlike the 2D editor (where any click lands somewhere on the image), a
      // pin needs a real surface — a miss has no meaningful depth.
      if (activeTool === 'comment') {
        if (!onPlaceComment) return;
        const p = pickCloudPoint();
        if (!p) {
          showPickMiss();
          return;
        }
        onPlaceComment(p.x, p.y, p.z);
        return;
      }

      if (activeTool === 'point-3d') {
        if (!onAddPoint3D || !activeClassId) return;
        const p = pickCloudPoint();
        if (!p) {
          showPickMiss();
          return;
        }
        onAddPoint3D({x: p.x, y: p.y, z: p.z}, activeClassId);
        return;
      }

      // Keypoints, as in the 2D editor: a class carrying a skeleton preset drops
      // all of its joints at once, centered on the picked point and facing the
      // camera, so the labeler nudges joints instead of click-placing each one.
      if (activeTool === 'keypoint-3d' && activeClassId) {
        const skel = skeletonFromSettings(
          classesRef.current.find(c => c.id === activeClassId)?.settings
        );
        if (skel) {
          const p = pickCloudPoint();
          if (!p) {
            showPickMiss();
            return;
          }
          const cam = ctxRef.current.camera;
          const right = new THREE.Vector3();
          const up = new THREE.Vector3();
          const forward = new THREE.Vector3();
          cam.matrixWorld.extractBasis(right, up, forward);
          // extractBasis' third axis points back toward the camera; the
          // schematic's +z is depth away from the viewer.
          forward.negate();
          return void onAddKeypoints3D?.(
            layoutSkeleton3D(skel, {
              center: [p.x, p.y, p.z],
              right: right.toArray(),
              up: up.toArray(),
              forward: forward.toArray(),
              size: skeletonWorldSize(cam, cam.position.distanceTo(p), rect),
            }),
            activeClassId
          );
        }
        // No skeleton on the class: fall through to free click-placement below.
      }

      if (
        activeTool === 'polyline-3d' ||
        activeTool === 'polygon-3d' ||
        activeTool === 'keypoint-3d'
      ) {
        if (!activeClassId) return;
        const p = pickCloudPoint();
        if (!p) {
          showPickMiss();
          return;
        }
        pending3DRef.current.push([p.x, p.y, p.z]);
        rebuild3DPreviewRef.current(THREE);
        ctxRef.current.requestRedraw();
        return;
      }

      if (onSelect) {
        syncScreenMarkersForPickingRef.current();
        const targets = [...ctxRef.current.cuboidGroup.children];
        if (annoGroupRef.current) targets.push(...annoGroupRef.current.children);
        // Recursive: cuboids are now named groups, so the actual hit is a child
        // (pick mesh / edges) — walk up to the nearest named ancestor.
        const hits = raycaster.intersectObjects(targets, true);
        let pickedId: string | null = null;
        for (const h of hits) {
          let o: import('three').Object3D | null = h.object;
          while (o && !o.name) o = o.parent;
          if (o?.name) {
            pickedId = o.name;
            break;
          }
        }
        if (pickedId) {
          onSelect(
            pickedId,
            e.shiftKey ? 'add' : e.ctrlKey || e.metaKey ? 'toggle' : 'replace'
          );
        } else {
          onSelect(null, 'replace');
        }
      }
    };

    /** Drop the in-progress shape's preview and vertices. */
    const discardPending = () => {
      pending3DRef.current = [];
      if (previewGroupRef.current) clearGroup(previewGroupRef.current);
      ctxRef.current?.requestRedraw();
    };

    /**
     * Commit the in-progress polyline/polygon/keypoint shape. `fromDblClick`
     * strips the duplicate trailing vertices the double-click's own two clicks
     * appended; an Enter finish has no such artifact.
     */
    const finishPending = (fromDblClick: boolean) => {
      const pts = pending3DRef.current;
      if (pts.length === 0 || !activeClassId) return;
      const cleaned = pts.map(p => [...p] as [number, number, number]);
      if (fromDblClick) {
        while (cleaned.length >= 2) {
          const a = cleaned[cleaned.length - 1];
          const b = cleaned[cleaned.length - 2];
          if (
            Math.abs(a[0] - b[0]) < 1e-6 &&
            Math.abs(a[1] - b[1]) < 1e-6 &&
            Math.abs(a[2] - b[2]) < 1e-6
          ) {
            cleaned.pop();
          } else break;
        }
      }
      discardPending();
      if (activeTool === 'polyline-3d' && cleaned.length >= 2) {
        onAddPolyline3D?.({points: cleaned}, activeClassId);
      } else if (activeTool === 'polygon-3d' && cleaned.length >= 3) {
        onAddPolygon3D?.({exterior: cleaned}, activeClassId);
      } else if (activeTool === 'keypoint-3d' && cleaned.length >= 1) {
        onAddKeypoints3D?.(
          {nodes: cleaned.map(([x, y, z]) => ({x, y, z, visibility: 2 as const}))},
          activeClassId
        );
      }
    };

    // Double-click finishes the in-progress polyline/polygon/keypoint shape.
    const handleDblClick = () => finishPending(true);

    // Enter finishes it too — the 2D editor's key, which free keypoint
    // placement especially needs (a lone joint has no second click to double
    // on). Esc is not handled here: the editor page owns that peel order and
    // reaches the pending shape through `cancelPendingShape`.
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || pending3DRef.current.length === 0) return;
      // Never steal Enter from a field being typed in (comment draft, class
      // name, …) — the editor's other shortcuts bail the same way.
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      finishPending(false);
    };

    // Right-click opens the object menu, mirroring the 2D canvas. The vertex
    // handler runs first (capture phase, on the container) and stops
    // propagation when the click deletes a vertex, so that gesture wins.
    const handleContextMenu = async (e: MouseEvent) => {
      if (!onContextMenu || !ctxRef.current) return;
      // Segmentation owns the pointer while armed; so does an orbit/pan drag
      // that happened to end on the right button.
      if (segModeRef.current !== 'off') return;
      const down = clickDownRef.current;
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
      e.preventDefault();
      const THREE = await import('three');
      const rect = dom.getBoundingClientRect();
      const mouse = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(mouse, ctxRef.current.camera);
      raycaster.params.Line = {threshold: 0.1};
      syncScreenMarkersForPickingRef.current();
      const targets = [...ctxRef.current.cuboidGroup.children];
      if (annoGroupRef.current) targets.push(...annoGroupRef.current.children);
      let annotationId: string | null = null;
      for (const h of raycaster.intersectObjects(targets, true)) {
        let o: import('three').Object3D | null = h.object;
        while (o && !o.name) o = o.parent;
        if (o?.name) {
          annotationId = o.name;
          break;
        }
      }
      // The cloud point under the cursor is the 3D "paste here" anchor; a miss
      // (empty space) leaves it null and paste falls back to in-place.
      const hit = pointsRef.current
        ? pickCloudPointAtRef.current(
            THREE,
            e.clientX - rect.left,
            e.clientY - rect.top
          )
        : null;
      onContextMenu({
        x: e.clientX,
        y: e.clientY,
        world: hit ? [hit.x, hit.y, hit.z] : null,
        annotationId,
      });
    };

    const handlePointerDown = (e: PointerEvent) => {
      clickDownRef.current = {x: e.clientX, y: e.clientY};
    };

    // Preview the point the next placement click would take, so a vertex
    // about to jump to a box corner, a guide line or a cloud point says so
    // before the click — the same contract the dimension and guide tools keep.
    // The full resolver runs here (object/guide snap > cloud pick > ground
    // plane): a marker only for the discrete snaps left the cloud — the
    // overwhelmingly common target — silent, which read as "not snapping".
    // The cloud pick costs a picking render + readback, so the probe is rAF
    // gated to one per frame; three is preloaded (not awaited per event) so
    // the move handler stays synchronous.
    let three: typeof import('three') | null = null;
    let hoverDisposed = false;
    let hoverPending = false;
    let lastHover: PointerEvent | null = null;
    void import('three').then(mod => {
      if (!hoverDisposed) three = mod;
    });

    const probeSnap = () => {
      const mod = three;
      if (!mod || !ctxRef.current) return;
      const e = lastHover;
      if (!e) return;
      const rect = dom.getBoundingClientRect();
      drawSnapMarkerRef.current(
        mod,
        resolvePlacementCandidateRef.current(
          mod,
          e.clientX - rect.left,
          e.clientY - rect.top
        )
      );
    };

    const handleHover = (e: PointerEvent) => {
      // Segmentation drawing owns the pointer; the select tool places nothing.
      if (segModeRef.current !== 'off' || !PLACING_3D_TOOLS.has(activeTool)) return;
      lastHover = e;
      if (hoverPending) return;
      hoverPending = true;
      requestAnimationFrame(() => {
        hoverPending = false;
        if (!hoverDisposed) probeSnap();
      });
    };

    const handleHoverLeave = () => {
      lastHover = null;
      clearSnapMarkerRef.current();
    };

    dom.addEventListener('pointerdown', handlePointerDown);
    dom.addEventListener('pointermove', handleHover);
    dom.addEventListener('pointerleave', handleHoverLeave);
    dom.addEventListener('click', handleClick);
    dom.addEventListener('dblclick', handleDblClick);
    dom.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      hoverDisposed = true;
      dom.removeEventListener('pointerdown', handlePointerDown);
      dom.removeEventListener('pointermove', handleHover);
      dom.removeEventListener('pointerleave', handleHoverLeave);
      dom.removeEventListener('click', handleClick);
      dom.removeEventListener('dblclick', handleDblClick);
      dom.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('keydown', handleKeyDown);
      clearSnapMarkerRef.current();
      // Drop a half-built shape when the tool/class context changes.
      pending3DRef.current = [];
      if (previewGroupRef.current) {
        clearGroup(previewGroupRef.current);
        ctxRef.current?.requestRedraw();
      }
    };
  }, [
    isReady,
    onSelect,
    onContextMenu,
    onAddPoint3D,
    onAddPolyline3D,
    onAddPolygon3D,
    onAddKeypoints3D,
    onPlaceComment,
    activeTool,
    activeClassId,
    showPickMiss,
  ]);

  const orthoLabel = (axis: OrthoAxis) =>
    axis === 'top'
      ? t('annotate.orthoViews.top')
      : axis === 'front'
        ? t('annotate.orthoViews.front')
        : t('annotate.orthoViews.side');

  // Surface the full load pipeline: download (with byte progress) → parse →
  // build, mirroring the file viewer's step-by-step feedback. Streaming LOD
  // never downloads the original — it reports through loadStage ('parsing'
  // while the octree opens) and the LOD stats badge afterwards.
  const isDownloading = !data && !octreeSource && !sequenceFrame;
  const loadingLabel = isDownloading
    ? t('annotate.pointCloudLoading.downloading')
    : loadStage === 'parsing'
      ? t('annotate.pointCloudLoading.parsing')
      : loadStage === 'building'
        ? t('annotate.pointCloudLoading.building')
        : null;

  return (
    <div className={className ?? 'relative flex h-full w-full bg-[#0b1220] text-white'}>
      {/* The ortho renderers attach to these divs once at scene init, so
          hiding is CSS-only — unmounting would orphan their canvases. */}
      <>
        <div
          ref={orthoPanelRef}
          style={{width: orthoWidth}}
          className={cn(
            'flex shrink-0 flex-col border-r border-border',
            !showOrthoViews && 'hidden'
          )}
        >
          {(
            [
              ['top', topViewRef],
              ['front', frontViewRef],
              ['side', sideViewRef],
            ] as const
          ).map(([axis, viewRef], i) => (
            <Fragment key={axis}>
              <div
                className="relative min-h-0"
                style={{flexGrow: orthoRows[i], flexShrink: 1, flexBasis: 0}}
              >
                <div
                  ref={viewRef}
                  className="absolute inset-0 [&>canvas]:block [&>canvas]:h-full [&>canvas]:w-full"
                />
                <canvas
                  ref={
                    axis === 'top'
                      ? orthoOverlayTopRef
                      : axis === 'front'
                        ? orthoOverlayFrontRef
                        : orthoOverlaySideRef
                  }
                  className="pointer-events-none absolute inset-0 z-10 h-full w-full"
                />
                <canvas
                  ref={el => {
                    if (el) orthoSegOverlaysRef.current[axis] = el;
                    else delete orthoSegOverlaysRef.current[axis];
                  }}
                  className="pointer-events-none absolute inset-0 z-20 h-full w-full"
                />
                <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-black/50 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-white/80">
                  {orthoLabel(axis)}
                </span>
              </div>
              {i < 2 && (
                <div
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label={t('annotate.orthoViews.resizeRow')}
                  className="h-1 shrink-0 cursor-row-resize bg-border transition-colors hover:bg-primary/40"
                  onPointerDown={e => {
                    e.preventDefault();
                    handleOrthoRowResizeStart(i as 0 | 1, e.clientY);
                  }}
                />
              )}
            </Fragment>
          ))}
        </div>
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t('annotate.orthoViews.resize')}
          className={cn(
            'w-1 shrink-0 cursor-col-resize bg-border transition-colors hover:bg-primary/40',
            !showOrthoViews && 'hidden'
          )}
          onPointerDown={e => {
            e.preventDefault();
            handleOrthoResizeStart(e.clientX);
          }}
        />
      </>
      <div
        ref={containerRef}
        className="relative min-h-0 min-w-0 flex-1 [&>canvas]:block [&>canvas]:h-full [&>canvas]:w-full"
      >
        <canvas
          ref={segOverlayRef}
          className="pointer-events-none absolute inset-0 z-10 h-full w-full"
        />
        {isReady && (
          <OrbitFeedbackOverlay
            read={readOrbitFeedback}
            project={gizmoProject}
            subscribe={frameSubscribe}
          />
        )}
        {topLeftOverlay && (
          <div className="absolute left-2 top-2 z-20 flex flex-wrap items-center gap-2">
            {topLeftOverlay}
          </div>
        )}
        {topCenterOverlay && (
          <div className="absolute inset-x-12 top-2 z-20 flex flex-wrap items-center justify-center gap-2">
            {topCenterOverlay}
          </div>
        )}
        {(isReady || topRightOverlay) && (
          <div className="absolute right-2 top-2 z-20 flex flex-col items-end gap-2">
            {isReady && (
              <ViewportGizmo
                project={gizmoProject}
                subscribe={frameSubscribe}
                onAxis={gizmoAlignAxis}
                onOrbitStart={gizmoOrbitStart}
                onOrbit={gizmoOrbit}
                onOrbitEnd={gizmoOrbitEnd}
                onDolly={gizmoDolly}
                onPan={gizmoPan}
                onFit={fitToView}
                projection={projection}
                onProjectionChange={setProjection}
              />
            )}
            {topRightOverlay}
          </div>
        )}
        {isReady && issues && issues.length + (commentDraft ? 1 : 0) > 0 && (
          <IssueMarkers3DOverlay
            issues={issues}
            selectedIssueId={selectedIssueId}
            draft={commentDraft}
            isSubmitting={isSubmittingComment}
            project={projectWorldPoints}
            subscribe={frameSubscribe}
            onSelectIssue={onSelectIssue ?? noop}
            onSubmitDraft={onSubmitCommentDraft ?? noop}
            onCancelDraft={onCancelCommentDraft ?? noop}
          />
        )}
        {bottomLeftOverlay && (
          <div className="pointer-events-none absolute inset-0 z-20">
            {bottomLeftOverlay}
          </div>
        )}
        {loadingLabel && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/40">
            <div className="flex flex-col items-center gap-2">
              <Loader2 className="h-8 w-8 animate-spin text-white" />
              <p className="text-sm text-white/80">{loadingLabel}</p>
              {isDownloading && downloadProgress && (
                <p className="text-xs text-white/50">
                  {formatBytes(downloadProgress.loaded)}
                  {downloadProgress.total
                    ? ` / ${formatBytes(downloadProgress.total)}`
                    : ''}
                </p>
              )}
            </div>
          </div>
        )}
        {/* Streaming-LOD indicator: points on screen vs the whole cloud. */}
        {lodStats && (
          <div className="pointer-events-none absolute bottom-2 right-2 z-10 rounded bg-black/50 px-2 py-0.5 text-[10px] tabular-nums text-white/80">
            {formatPointCount(lodStats.shownPoints)}
            {' / '}
            {formatPointCount(lodStats.totalPoints)} pts
            {lodStats.loadingNodes > 0 ? ' …' : ''}
          </div>
        )}
        {error && (
          <div className="pointer-events-none absolute inset-x-0 top-2 mx-auto w-fit rounded bg-destructive/90 px-3 py-1 text-xs text-white">
            {t('annotate.pointCloudError', {message: error})}
          </div>
        )}
        {pickMiss && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 mx-auto w-fit rounded bg-black/70 px-3 py-1 text-xs text-white">
            {t('annotate.pickMiss')}
          </div>
        )}
      </div>
    </div>
  );
}

const PointCloudCanvas = forwardRef(PointCloudCanvasInner);
export default PointCloudCanvas;
