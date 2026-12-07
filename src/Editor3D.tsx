import {useCallback, useEffect, useMemo, useRef, useState} from 'react';

import {
  AlertCircle,
  ArrowDownToLine,
  Boxes,
  Camera,
  FileBox,
  FileUp,
  Grip,
  Image as ImageIcon,
  LockKeyhole,
  LockKeyholeOpen,
  MessagesSquare,
  Move3d,
  PaintBucket,
  PenLine,
  Rotate3d,
  Ruler,
  Scale3d,
  Settings2,
  Shapes,
  Shrink,
  Tags,
  Wand2,
} from 'lucide-react';
import {toast} from 'sonner';

import AutoSegmentDialog from '@/components/AutoSegmentDialog';
import CanvasContextMenu, {
  type CanvasContextMenuState,
} from '@/components/CanvasContextMenu';
import ClassesPanel from '@/components/ClassesPanel';
import DimensionsPanel from '@/components/DimensionsPanel';
import DisplaySettingsPanel from '@/components/DisplaySettingsPanel';
import EditorFooter from '@/components/EditorFooter';
import EditorHeader from '@/components/EditorHeader';
import EditorLockBanner from '@/components/EditorLockBanner';
import GuidesPanel from '@/components/GuidesPanel';
import type {CommentDraft3D} from '@/components/IssueMarkers3DOverlay';
import IssuesPanel from '@/components/IssuesPanel';
import LabelImportDialog from '@/components/LabelImportDialog';
import ObjectProperties from '@/components/ObjectProperties';
import ObjectsPanel, {type SegInstanceRow} from '@/components/ObjectsPanel';
import OctreeBuildDialog from '@/components/OctreeBuildDialog';
import OctreePanel from '@/components/OctreePanel';
import PointCloudCanvas, {
  type AutoSegmentRunParams,
  type PointCloudCanvasHandle,
  type PointCloudColorView,
  type PointCloudInfo,
  type PointCloudSegStats,
  type SegmentationEntry,
  type Vector3DGeometry,
  type WorldMarker,
} from '@/components/PointCloudCanvas';
import RawDataDialog from '@/components/RawDataDialog';
import ShortcutsDialog from '@/components/ShortcutsDialog';
import TimelinePanel from '@/components/TimelinePanel';
import TagsPanel from '@/components/TagsPanel';
import TexturePanel from '@/components/TexturePanel';
import TextureRegistrationPanel from '@/components/TextureRegistrationPanel';
import ThumbnailPanel from '@/components/ThumbnailPanel';
import ToolHintsOverlay from '@/components/ToolHintsOverlay';
import ToolSidebar, {type ToolClassOption} from '@/components/ToolSidebar';
import ClassEditorDialog from '@/components/ClassEditorDialog';
import TagMetaEditorDialog, {
  type TagMetaPayload,
} from '@/components/TagMetaEditorDialog';
import Hint from '@/ui/Hint';
import {Button} from '@/ui/button';
import {Tabs, TabsContent, TabsList, TabsTrigger} from '@/ui/tabs';
import {
  dimensionPlacementStep,
  guideHelp,
  toolDefsFor,
  toolForShortcut,
  type ToolFeatures,
} from '@/constants/tools';
import {
  DEFAULT_CLASS_GEOMETRY,
  EDITOR_GEOMETRIES,
  isEditableRow,
  isEditorClass,
  isStoreRow,
  keptSaveItem,
} from '@/constants/geometries';
import {
  useAnnotations,
  useAnnotationTags,
  useClasses,
  useClassGeometryUsage,
  useCreateClass,
  useCreateIssue,
  useCreateTagMeta,
  useCurrentUserId,
  useDeleteIssue,
  useDeleteSampleOctree,
  useDeleteSampleTexture,
  useDeleteSampleThumbnail,
  useFetchAnnotations,
  useHostFeatures,
  useHostFunctions,
  useSequenceFeature,
  useKeypointPresets,
  usePrefetchNeighbor,
  useRefreshAnnotations,
  useRemoveAnnotationTag,
  useRemoveSampleTag,
  useReplaceAnnotations,
  useReplaceSampleDimensions,
  useReplaceSampleGuides,
  useSample,
  useSampleDimensions,
  useSampleGuides,
  useSampleIssues,
  useSampleTags,
  useSiblingSamples,
  useTagMetas,
  useUpdateClass,
  useUpdateIssueStatus,
  useUpdateSample,
  useUpdateSampleStatus,
  useUpdateTagMeta,
  useUploadSampleOctree,
  useUploadSampleTexture,
  useUploadSampleThumbnail,
  useUpsertAnnotationTag,
  useUpsertSampleTag,
  useWritable,
} from '@/host/hooks';
import {useEditorI18n} from '@/i18n/useEditorI18n';
import {useResizableSidebar} from '@/lib/useResizableSidebar';
import type {ReplaceAnnotationsItem} from '@/types/annotation';
import {editableGeometries} from '@/lib/class-geometry';
import type {DimensionRenderStyle} from '@/lib/dimension-render';
import type {SnapCandidate} from '@/lib/dimension-snap';
import {skeletonSettingsFromPreset} from '@/lib/keypoint-skeleton';
import {
  DEFAULT_CONTINUOUS_ROTATION,
  DEFAULT_ORBIT_PIVOT_MODE,
  isOrbitPivotMode,
  type OrbitPivotMode,
} from '@/lib/orbit-drag';
import {
  histogramLabels,
  LABEL_FIELD_MAX_DISTINCT,
} from '@/lib/point-cloud-label-fields';
import {parsePointLabels} from '@/lib/point-cloud-parse';
import {
  correspondenceColor as markerColor,
  reprojectionError,
  solveCameraMatrix,
} from '@/lib/point-cloud-uv-registration';
import type {SegVisibilityMode} from '@/lib/point-cloud-visibility';
import type {SampleDownloadProgress} from '@/host/host';
import {
  isRegistrationSolvable,
  metadataWithRegistration,
  sampleOctreeMeta,
  sampleSequenceMeta,
  sampleTextureMeta,
  shouldStreamOctree,
  type TextureCorrespondence,
  type TextureRegistration,
} from '@/lib/sample-meta';
import {
  annotationsAtFrame,
  followSelection,
  isVirtualId,
  parseVirtualId,
  trackFrameState,
  trackKeyframes,
  geometryCenter,
  trackOfId,
  virtualId,
} from '@/lib/sequence-frames';
import {useSequenceFrames} from '@/lib/useSequenceFrames';
import {cn} from '@/ui/cn';
import {
  useAnnotationEditor,
  type EditorAnnotation,
  type EditorDimension,
  type EditorGuide,
  type EditorTool,
  type SelectMode,
} from '@/store/annotation-editor';
import type {
  AnnotationGeometry,
  AnnotationRow,
  ClassDef,
  ClassGeometryType,
  CuboidGeometry,
  GeometryType,
  IssueStatus,
  Keypoints3DGeometry,
  Point3DGeometry,
  PointSegmentationGeometry,
  Polygon3DGeometry,
  Polyline3DGeometry,
  SampleStatus,
  TagMeta,
} from '@/types/dataset';
import type {DimensionGeometry, DimensionKind} from '@/types/dimension';
import type {GuideAxis, GuideGeometry, GuideKind} from '@/types/guide';

/** 치수 표시를 끈 동안 캔버스에 넘기는 고정 빈 배열 (매번 새 배열이면 재빌드된다). */
const EMPTY_DIMENSIONS: EditorDimension[] = [];

/** 가이드 표시를 끈 동안 캔버스에 넘기는 고정 빈 배열. */
const EMPTY_GUIDES: EditorGuide[] = [];

/** 가이드 도구가 U 로 순환하는 모드: X/Y/Z 축 가이드 또는 자유 2점 세그먼트. */
type GuideMode = 'axis-x' | 'axis-y' | 'axis-z' | 'segment';
const GUIDE_MODE_ORDER: GuideMode[] = ['axis-x', 'axis-y', 'axis-z', 'segment'];

const AUTOSAVE_MS = 30_000;

// Image extensions accepted as a point cloud sample's texture attachment.
const TEXTURE_UPLOAD_EXTS = ['png', 'jpg', 'jpeg', 'webp', 'bmp'];

// Segmentation paints per-point buffers that only exist on the full-load
// path — the streaming-LOD (view-only) editor shows these tools disabled.
const STREAMING_DISABLED_TOOLS: EditorTool[] = ['segment-lasso', 'segment-rect'];

const SIDEBAR_MIN_WIDTH = 220;
const SIDEBAR_MAX_WIDTH = 640;
const SIDEBAR_DEFAULT_WIDTH = 288;
const SIDEBAR_WIDTH_STORAGE_KEY = 'cvp.annotate.sidebarWidth';

// 사이드바 탭 시인성 단계(@container/tabs 기준): 아이콘은 항상 남기고, 라벨을
// 붙일 폭이 없으면 라벨만 감춘다(이름은 hover 시 title 툴팁으로 보인다).
// 상단 탭은 4 ~ 5개다(속성은 오브젝트 목록의 행별 접이식 패널로, 3D의 치수·가이드는
// 오브젝트 탭의, 텍스처는 샘플 탭의 서브탭으로 들어간다). 이슈 탭과 샘플 탭의 태그 ·
// 썸네일 서브탭은 host 의 선택 묶음이 있을 때만 있다.
// Tailwind 가 찾도록 클래스 이름을 통째로 적는다.
const GRID_COLS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
  5: 'grid-cols-5',
};
const TAB_ICON_CLASS = 'h-3.5 w-3.5 shrink-0';
const TAB_LABEL_CLASS = 'hidden min-w-0 truncate @[28rem]/tabs:inline';
// 서브탭은 상위 탭보다 개수가 적어 폭에 여유가 있으므로 항상 아이콘+텍스트로 둔다.
// 상위 탭(알약형 세그먼트)과 같은 모양이면 계층이 헷갈리므로 서브탭은 밑줄형으로
// 그린다: 배경 없는 스트립에 공통 하단 경계선, 활성 탭만 primary 밑줄.
const SUBTAB_LIST_CLASS =
  'mx-2 mb-1 grid h-8 w-auto rounded-none border-b border-border bg-transparent p-0';
const SUBTAB_TRIGGER_CLASS =
  '-mb-px min-w-0 gap-1 rounded-none border-b-2 border-transparent px-1 text-[11px] ' +
  'data-[state=active]:border-primary data-[state=active]:bg-transparent ' +
  'data-[state=active]:shadow-none';
const SUBTAB_ICON_CLASS = 'h-3.5 w-3.5 shrink-0';
const SUBTAB_LABEL_CLASS = 'min-w-0 truncate';
const ORTHO_VIEWS_STORAGE_KEY = 'cvp.annotate.showOrthoViews';
const CONTINUOUS_ROTATION_STORAGE_KEY = 'cvp.annotate.continuousRotation';
const ORBIT_PIVOT_MODE_STORAGE_KEY = 'cvp.annotate.orbitPivotMode';
/**
 * Drawing tools allowed for a class's geometry type, or null for unconstrained
 * ('any'). Used to auto-select a matching tool when the class changes.
 */
function drawToolsForGeometry(geometryType: string | undefined): EditorTool[] | null {
  switch (geometryType) {
    case 'cuboid':
      return ['cuboid'];
    case 'point_3d':
      return ['point-3d'];
    case 'polyline_3d':
      return ['polyline-3d'];
    case 'polygon_3d':
      return ['polygon-3d'];
    case 'keypoints_3d':
      return ['keypoint-3d'];
    case 'point_segmentation':
      return ['segment-lasso', 'segment-rect'];
    default:
      return null;
  }
}

/** Geometry a drawing tool produces, or null for non-geometry tools (select/pan). */
function toolGeometry(tool: EditorTool): GeometryType | null {
  switch (tool) {
    case 'cuboid':
      return 'cuboid';
    case 'point-3d':
      return 'point_3d';
    case 'polyline-3d':
      return 'polyline_3d';
    case 'polygon-3d':
      return 'polygon_3d';
    case 'keypoint-3d':
      return 'keypoints_3d';
    default:
      return null;
  }
}

/** A class can be drawn with a tool when its geometry matches or is wildcard. */
function classMatchesGeometry(c: ClassDef, geom: GeometryType): boolean {
  return c.geometry_type === geom || c.geometry_type === 'any';
}

interface QuickClassForm {
  name: string;
  color: string;
  geometryType: ClassGeometryType;
  hotkey: string;
  /** Selected keypoint skeleton preset (only for keypoint geometries). */
  keypointPresetId: string | null;
}

const DEFAULT_QUICK_CLASS_FORM: QuickClassForm = {
  name: '',
  color: '#007AFF',
  geometryType: DEFAULT_CLASS_GEOMETRY,
  hotkey: '',
  keypointPresetId: null,
};

function formatTime(ms: number | null): string {
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString();
}

/**
 * 오브젝트 행의 접이식 속성에 붙는 객체 태그 블록. 어느 행이든 펼칠 수 있으므로
 * 페이지의 "선택된 객체" 상태에 기대지 않고 행마다 자기 태그를 직접 조회한다.
 * 서버 id가 없는(아직 저장 전) 객체는 붙일 곳이 없어 안내 문구만 보여준다.
 */
function AnnotationObjectTags({
  serverAnnotationId,
  tagMetas,
}: {
  serverAnnotationId: string | null;
  tagMetas: TagMeta[];
}) {
  const {t} = useEditorI18n();
  const {data: tags = []} = useAnnotationTags(serverAnnotationId ?? undefined);
  const upsertMutation = useUpsertAnnotationTag();
  const removeMutation = useRemoveAnnotationTag();
  const appliedTags = useMemo(
    () => tags.map(tg => ({id: tg.id, tag_meta_id: tg.tag_meta_id, value: tg.value})),
    [tags]
  );
  if (!serverAnnotationId) {
    return (
      <div className="flex flex-col gap-1 p-3">
        <h3 className="text-sm font-semibold">{t('annotate.properties.objectTags')}</h3>
        <p className="text-xs text-muted-foreground">
          {t('annotate.properties.tagsUnsavedHint')}
        </p>
      </div>
    );
  }
  return (
    <TagsPanel
      title={t('annotate.properties.objectTags')}
      tagMetas={tagMetas}
      appliedTags={appliedTags}
      availableScope="annotation"
      collapsible
      onAdd={(tagMetaId, value) =>
        void upsertMutation.mutateAsync({
          annotationId: serverAnnotationId,
          tagMetaId,
          value,
        })
      }
      onRemove={id => void removeMutation.mutateAsync(id)}
      onValueChange={(id, value) => {
        const existing = tags.find(tg => tg.id === id);
        if (!existing) return;
        void upsertMutation.mutateAsync({
          annotationId: serverAnnotationId,
          tagMetaId: existing.tag_meta_id,
          value,
        });
      }}
    />
  );
}

export interface Editor3DProps {
  /** 여는 샘플. 앱이 불러온 뒤에 그린다(불러오는 중 · 없는 샘플 안내는 앱의 몫이다). */
  sampleId: string;
  /** 샘플의 데이터셋. */
  datasetId: string;
  /** 키포인트 프리셋을 읽는 프로젝트. */
  projectId: string | undefined;
  /** 같은 데이터셋의 다른 샘플을 연다(이전 · 다음 · 목록에서 고르기). */
  onOpenSample: (sampleId: string) => void;
  /** 편집기를 떠나 샘플 목록으로 간다. */
  onBack: () => void;
  /** 키포인트 프리셋 관리 화면으로 간다. 주지 않으면 클래스 대화상자에 관리 링크가 없다. */
  onOpenKeypointPresets?: () => void;
}

/**
 * 3D(포인트 클라우드) 라벨링 편집기. 앱의 데이터는 host 포트(`host/host.ts`)로만 받고,
 * 주소 · 화면 이동은 props 로 받는다(docs/guides/editor-boundary.md).
 */
export default function Editor3D({
  sampleId,
  datasetId,
  projectId,
  onOpenSample,
  onBack,
  onOpenKeypointPresets,
}: Editor3DProps) {
  const {writable, lockReason} = useWritable(datasetId);
  const {t} = useEditorI18n();
  const {getSampleContent, getSampleTexture, octreeUrl, saveErrorKind, errorText} =
    useHostFunctions();
  const fetchAnnotations = useFetchAnnotations();
  const prefetchNeighbor = usePrefetchNeighbor();
  const refreshAnnotations = useRefreshAnnotations();
  const pointCloudCanvasRef = useRef<PointCloudCanvasHandle>(null);
  const [isCapturingSnapshot, setIsCapturingSnapshot] = useState(false);
  // Post-hoc octree (CVPO) conversion of the open cloud; 0–100 while running.
  const [octreeBuildPercent, setOctreeBuildPercent] = useState<number | null>(null);
  // Aborts the running conversion (dialog cancel / close).
  const octreeAbortRef = useRef<AbortController | null>(null);

  // Point cloud download failure, surfaced as an error overlay.
  // mediaReloadKey is bumped by the retry button to re-run the fetch effect.
  const [mediaError, setMediaError] = useState(false);
  const [mediaReloadKey, setMediaReloadKey] = useState(0);
  const [pointCloudBuffer, setPointCloudBuffer] = useState<ArrayBuffer | null>(null);
  // Streaming-LOD source (CVPO octree) — replaces the full download whenever
  // the sample has an octree, unless the user switched this sample to full load.
  const [pointCloudOctreeSource, setPointCloudOctreeSource] = useState<{
    url: string;
    headers?: Record<string, string>;
  } | null>(null);
  // Per-sample override: streaming LOD is view-only, so editing needs the whole
  // original buffer. Holds the sample id the user switched to full-file load.
  const [fullLoadSampleId, setFullLoadSampleId] = useState<string | null>(null);
  const [pointCloudProgress, setPointCloudProgress] =
    useState<SampleDownloadProgress | null>(null);
  // Point cloud color view: raw RGB, class labels, or scalar colormaps.
  const [pointCloudColorMode, setPointCloudColorMode] =
    useState<PointCloudColorView>('rgb');
  // Cloud facts from the canvas (point count, available scalar fields).
  const [pointCloudInfo, setPointCloudInfo] = useState<PointCloudInfo | null>(null);
  // Texture attachment (same-named image next to the PLY): object URL for the
  // sidebar preview and an ImageBitmap feeding the canvas texture color view.
  const [textureUrl, setTextureUrl] = useState<string | null>(null);
  const [textureBitmap, setTextureBitmap] = useState<ImageBitmap | null>(null);
  // Upload state surfaced in the texture tab (drag highlight/confirm live there).
  const [textureUploading, setTextureUploading] = useState(false);
  const [textureError, setTextureError] = useState<string | null>(null);
  // Projective texture registration (UV-less clouds): working correspondences,
  // the pair being collected, and save state while the panel is open.
  const [uvRegOpen, setUvRegOpen] = useState(false);
  const [uvRegPoints, setUvRegPoints] = useState<TextureCorrespondence[]>([]);
  const [uvRegPendingWorld, setUvRegPendingWorld] = useState<
    [number, number, number] | null
  >(null);
  const [uvRegPendingPx, setUvRegPendingPx] = useState<[number, number] | null>(null);
  const [uvRegSaving, setUvRegSaving] = useState(false);
  // Per-point label import (.label/.labels/segment.npy) → point_segmentation.
  const labelInputRef = useRef<HTMLInputElement>(null);
  const [labelImportMsg, setLabelImportMsg] = useState<string | null>(null);
  // Result messages (label import / auto-segment) dismiss themselves so they
  // don't linger over the 3D view.
  useEffect(() => {
    if (!labelImportMsg) return;
    const id = window.setTimeout(() => setLabelImportMsg(null), 8000);
    return () => window.clearTimeout(id);
  }, [labelImportMsg]);
  const [labelImportPending, setLabelImportPending] = useState<{
    labels: Int32Array;
    values: Array<{value: number; count: number}>;
    defaultMapping?: Record<number, string | null>;
  } | null>(null);
  const [cuboidTransformMode, setCuboidTransformMode] = useState<
    'translate' | 'rotate' | 'scale'
  >('translate');
  // Rotate gizmo axis lock: on = yaw-only ring (up axis), off = all 3 rings.
  // Alt-hold inside the canvas still unlocks temporarily either way.
  const [rotationAxisLock, setRotationAxisLock] = useState(true);
  // Scene up axis: Y-up (default) or Z-up (LiDAR). Orients the ortho views,
  // keyboard camera, tool ground planes, and cuboid height axis. Persisted per
  // dataset; automatic detection from file metadata is unreliable, so the
  // manual toggle is the source of truth.
  const [sceneUpAxis, setSceneUpAxis] = useState<'y' | 'z'>('y');
  // Point visibility rules for segmentation labeling: a global label-based mode
  // plus individually hidden classes. Display-only — saving is unaffected.
  const [segVisibilityMode, setSegVisibilityMode] = useState<SegVisibilityMode>('all');
  const [hiddenSegClassIds, setHiddenSegClassIds] = useState<string[]>([]);
  // Surface (occlusion-aware, GPU-picked) vs through (frustum) region selection.
  const [segSelectionScope, setSegSelectionScope] = useState<'surface' | 'through'>(
    'surface'
  );
  // Elevation slice (normalized over the up-axis range) and the measure tool.
  const [sliceRange, setSliceRange] = useState<[number, number]>([0, 1]);
  // Docked top/front/side ortho views visibility (persisted across sessions).
  const [showOrthoViews, setShowOrthoViews] = useState(() => {
    if (typeof window === 'undefined') {
      return true;
    }
    return window.localStorage.getItem(ORTHO_VIEWS_STORAGE_KEY) !== '0';
  });
  // Free 3D orbit that keeps spinning past the vertical poles (persisted).
  const [continuousRotation, setContinuousRotation] = useState(() => {
    const stored =
      typeof window === 'undefined'
        ? null
        : window.localStorage.getItem(CONTINUOUS_ROTATION_STORAGE_KEY);
    return stored === null ? DEFAULT_CONTINUOUS_ROTATION : stored === '1';
  });
  // What a 3D rotation drag pivots on (persisted; unknown values fall back).
  const [orbitPivotMode, setOrbitPivotMode] = useState<OrbitPivotMode>(() => {
    if (typeof window === 'undefined') {
      return DEFAULT_ORBIT_PIVOT_MODE;
    }
    const stored = window.localStorage.getItem(ORBIT_PIVOT_MODE_STORAGE_KEY);
    return isOrbitPivotMode(stored) ? stored : DEFAULT_ORBIT_PIVOT_MODE;
  });
  const [segStats, setSegStats] = useState<PointCloudSegStats | null>(null);
  // Auto-segmentation dialog + whether its last run display-hid any points.
  const [autoSegOpen, setAutoSegOpen] = useState(false);
  const [autoSegHasHidden, setAutoSegHasHidden] = useState(false);
  // Instance id the segmentation tools add to (0 = auto: each region gesture
  // becomes its own new object).
  const [activeSegInstance, setActiveSegInstance] = useState(0);
  // Multi-selected instances (Ctrl/⌘+click in the objects panel), for merge
  // and for highlighting several objects at once in the canvas.
  const [selectedSegInstances, setSelectedSegInstances] = useState<number[]>([]);
  // The point-cloud camera's zoom in % of its fit framing, reported by the canvas.
  const [pcZoomPct, setPcZoomPct] = useState(100);
  // Points the streaming-LOD canvas draws right now (null on the full-load path).
  const [lodShownPoints, setLodShownPoints] = useState<number | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [lastSaveOk, setLastSaveOk] = useState(false);
  const [saveError, setSaveError] = useState<'conflict' | 'failed' | 'locked' | null>(
    null
  );
  const [sidebarTab, setSidebarTab] = useState('objects');
  // The Objects and Sample tabs group several panels into sub-tabs.
  const [objectsSubtab, setObjectsSubtab] = useState('objects');
  // host 의 선택 묶음(이슈 · 태그 · 작업 상태 · 썸네일). 없는 묶음의 화면은 그리지 않는다.
  const features = useHostFeatures();
  const toolFeatures = useMemo<ToolFeatures>(
    () => ({issues: features.issues}),
    [features.issues]
  );
  const [sampleSubtab, setSampleSubtab] = useState(features.tags ? 'tags' : 'texture');
  // Issues (review comments) tab + comment-tool draft pin.
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState<CommentDraft3D | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [rawDataOpen, setRawDataOpen] = useState(false);
  const [rawItems, setRawItems] = useState<ReplaceAnnotationsItem[]>([]);
  // Canvas right-click menu — screen anchor + the object under the cursor.
  const [contextMenu, setContextMenu] = useState<CanvasContextMenuState | null>(null);
  // Drag the divider to resize the right sidebar. Dragging left widens it; the
  // width is clamped and persisted to localStorage on release.
  const {width: sidebarWidth, startResize: handleSidebarResizeStart} =
    useResizableSidebar({
      storageKey: SIDEBAR_WIDTH_STORAGE_KEY,
      min: SIDEBAR_MIN_WIDTH,
      max: SIDEBAR_MAX_WIDTH,
      defaultWidth: SIDEBAR_DEFAULT_WIDTH,
    });
  // 오브젝트 탭의 하단 속성 패널 높이(%). 리렌더로 초기값이 흔들리면 안 되므로
  // 마운트 시점에 고정하고, 드래그 중에는 ref만 갱신했다가 손을 뗄 때 저장한다.
  // Quick "add class" flow triggered by clicking a tool that has no class for
  // its geometry. pendingClassTool is the tool to keep on success; previousTool
  // is restored on cancel.
  const [classDialogOpen, setClassDialogOpen] = useState(false);
  const [pendingClassTool, setPendingClassTool] = useState<EditorTool | null>(null);
  const [previousTool, setPreviousTool] = useState<EditorTool>('select');
  const [quickClassForm, setQuickClassForm] = useState<QuickClassForm>(
    DEFAULT_QUICK_CLASS_FORM
  );
  // Class create/edit dialog driven by the Classes tab (separate from the
  // tool-triggered quick-add flow above).
  const [classEditorOpen, setClassEditorOpen] = useState(false);
  const [classEditorMode, setClassEditorMode] = useState<'create' | 'edit'>('create');
  const [editingClass, setEditingClass] = useState<ClassDef | null>(null);
  const [classEditorForm, setClassEditorForm] = useState<QuickClassForm>(
    DEFAULT_QUICK_CLASS_FORM
  );
  // Tag-definition (tag meta) create/edit dialog driven by the Tags tab.
  const [tagMetaOpen, setTagMetaOpen] = useState(false);
  const [tagMetaMode, setTagMetaMode] = useState<'create' | 'edit'>('create');
  const [editingTagMeta, setEditingTagMeta] = useState<TagMeta | null>(null);

  const {data: sample} = useSample(sampleId);
  const {data: serverAnnotations} = useAnnotations(sampleId);
  // 시퀀스(docs/guides/host-port.md "시퀀스"): host 가 `sequence` 묶음을 줄 때만 판정한다. 판정이 null 이면 지금처럼
  // 단일 클라우드다. 꼴이 맞지 않으면(ok: false) 단일 클라우드로 잘못 열지 않고 오류를 보인다.
  const sequenceFeature = useSequenceFeature();
  const sequenceCheck = useMemo(
    () =>
      sequenceFeature && sample && sample.sample_type === 'point_cloud'
        ? sampleSequenceMeta(sample)
        : null,
    [sequenceFeature, sample]
  );
  const sequenceMeta = sequenceCheck?.ok ? sequenceCheck.meta : null;
  const isSequence = sequenceMeta !== null;
  const sequenceInvalid = sequenceCheck !== null && !sequenceCheck.ok;
  const sequenceRouted = sequenceCheck !== null;
  const currentFrame = useAnnotationEditor(s => s.currentFrame);
  const setSampleMeta = useAnnotationEditor(s => s.setSampleMeta);
  const sequenceFrames = useSequenceFrames({
    datasetId: sample?.dataset_id,
    sampleId: sample?.id,
    meta: sequenceMeta,
    feature: sequenceFeature,
    currentFrame,
  });
  // 샘플 탭의 서브탭. 시퀀스는 텍스처 · 옥트리를 감추고, 남는 것이 없으면 샘플 탭도 감춘다.
  const sampleSubtabs = useMemo(
    () =>
      [
        features.tags && 'tags',
        !isSequence && 'texture',
        features.thumbnail && 'thumbnail',
        !isSequence && 'octree',
      ].filter((tab): tab is string => typeof tab === 'string'),
    [features.tags, features.thumbnail, isSequence]
  );
  const shownSampleSubtab = sampleSubtabs.includes(sampleSubtab)
    ? sampleSubtab
    : (sampleSubtabs[0] ?? sampleSubtab);
  const shownSidebarTab =
    sidebarTab === 'sample' && sampleSubtabs.length === 0 ? 'objects' : sidebarTab;
  const sequenceFrameCount = sequenceMeta?.frameCount ?? 0;
  const sequenceFps = sequenceMeta?.fps ?? 0;
  // 시퀀스를 열면 프레임 수 · 재생 속도를 스토어에 싣는다. 단일 클라우드는 resetEditor 가 둔 처음 값('cloud')이다.
  useEffect(() => {
    if (!isSequence) return;
    setSampleMeta({
      sampleType: 'sequence',
      totalFrames: sequenceFrameCount,
      fps: sequenceFps,
    });
  }, [sample?.id, isSequence, sequenceFrameCount, sequenceFps, setSampleMeta]);
  const isPlaying = useAnnotationEditor(s => s.isPlaying);
  const setIsPlaying = useAnnotationEditor(s => s.setIsPlaying);
  const setCurrentFrame = useAnnotationEditor(s => s.setCurrentFrame);
  // 재생: 다음 프레임을 읽어 둔 뒤에만 넘어가고, 마지막 프레임에서 멈춘다. 읽지 못한 프레임에서는 기다린다.
  const isFrameReadyRef = useRef(sequenceFrames.isReady);
  isFrameReadyRef.current = sequenceFrames.isReady;
  useEffect(() => {
    if (!isSequence || !isPlaying) return;
    const timer = window.setInterval(
      () => {
        const {currentFrame: frame, totalFrames} = useAnnotationEditor.getState();
        if (frame >= totalFrames - 1) {
          setIsPlaying(false);
          return;
        }
        if (isFrameReadyRef.current(frame + 1)) setCurrentFrame(frame + 1);
      },
      1000 / Math.max(1, sequenceFps)
    );
    return () => window.clearInterval(timer);
  }, [isSequence, isPlaying, sequenceFps, setIsPlaying, setCurrentFrame]);
  // 재생 단추 · Space. 끝에서 누르면 처음부터 다시 돈다.
  const handleTogglePlay = useCallback(() => {
    const state = useAnnotationEditor.getState();
    if (state.isPlaying) {
      state.setIsPlaying(false);
      return;
    }
    if (state.currentFrame >= state.totalFrames - 1) state.setCurrentFrame(0);
    state.setIsPlaying(true);
  }, []);
  const handleSeekFrame = useCallback(
    (frame: number) => {
      setIsPlaying(false);
      setCurrentFrame(frame);
    },
    [setIsPlaying, setCurrentFrame]
  );
  const {data: siblingSamples} = useSiblingSamples(sample?.dataset_id ?? undefined);
  // Classes and tags are scoped to the dataset, not the project.
  const {data: classRows} = useClasses(sample?.dataset_id ?? undefined);
  const classes = useMemo(() => (classRows ?? []).filter(isEditorClass), [classRows]);
  // Keypoint skeleton presets are project-scoped (offered in the quick-add flow).
  const {data: keypointPresets} = useKeypointPresets(projectId ?? undefined);
  const {data: tagMetas = []} = useTagMetas(sample?.dataset_id ?? undefined);
  const {data: sampleTags = []} = useSampleTags(sampleId);
  const currentUserId = useCurrentUserId();
  const {data: issues = []} = useSampleIssues(sampleId);
  // CAD dimensions live in their own table, so they load and save through their
  // own RPC — but they share the editor store (and its undo history) so one
  // Ctrl+Z walks back through the user's last edit whichever kind it was.
  const {data: serverDimensions = []} = useSampleDimensions(sampleId);
  const replaceDimensionsMutation = useReplaceSampleDimensions();
  const storeDimensions = useAnnotationEditor(s => s.dimensions);
  const selectedDimensionId = useAnnotationEditor(s => s.selectedDimensionId);
  const areDimensionsDirty = useAnnotationEditor(s => s.areDimensionsDirty);
  const [hoveredDimensionId, setHoveredDimensionId] = useState<string | null>(null);
  const [dimensionKind, setDimensionKind] = useState<DimensionKind>('aligned');
  // 배치 중인 치수가 지금까지 받은 점 개수. 힌트 카드의 진행 상태 한 줄이
  // 이것으로 "다음에 무엇을 찍어야 하는지"를 말한다.
  const [dimensionPlaced, setDimensionPlaced] = useState(0);
  const handleDimensionPlacementChange = useCallback(
    (placed: number) => setDimensionPlaced(placed),
    []
  );
  // 3D 배치 도구가 마커를 찍고 있는 스냅 지점. 상태표시줄이 "다음 클릭이 어디에
  // 떨어지는지"를 좌표로 읽어준다 (스냅이 없으면 슬롯 자체가 사라진다).
  const [snapPoint, setSnapPoint] = useState<SnapCandidate | null>(null);
  const handleSnapChange = useCallback(
    (snap: SnapCandidate | null) => setSnapPoint(snap),
    []
  );
  // 렌더링 파라미터는 표시 설정에서 온다 (localStorage 영속).
  const showDimensions = useAnnotationEditor(s => s.showDimensions);
  const showCuboidAutoDimensions = useAnnotationEditor(s => s.showCuboidAutoDimensions);
  const dimensionSnap = useAnnotationEditor(s => s.dimensionSnap);
  const snapMarkerScale = useAnnotationEditor(s => s.snapMarkerScale);
  const snapMarkerColorMode = useAnnotationEditor(s => s.snapMarkerColorMode);
  const snapMarkerColor = useAnnotationEditor(s => s.snapMarkerColor);
  const snapMarkerStyle = useMemo(
    () => ({
      scale: snapMarkerScale,
      color: snapMarkerColorMode === 'custom' ? snapMarkerColor : null,
    }),
    [snapMarkerScale, snapMarkerColorMode, snapMarkerColor]
  );
  const zoomMinPct = useAnnotationEditor(s => s.zoomMinPct);
  const zoomMaxPct = useAnnotationEditor(s => s.zoomMaxPct);
  const zoomLimits = useMemo(
    () => ({minPct: zoomMinPct, maxPct: zoomMaxPct}),
    [zoomMinPct, zoomMaxPct]
  );
  const dimensionLineWidth = useAnnotationEditor(s => s.dimensionLineWidth);
  const dimensionTextSize = useAnnotationEditor(s => s.dimensionTextSize);
  const dimensionArrowSize = useAnnotationEditor(s => s.dimensionArrowSize);
  const dimensionTextMode = useAnnotationEditor(s => s.dimensionTextMode);
  const dimensionTerminator = useAnnotationEditor(s => s.dimensionTerminator);
  const dimensionDepthTest = useAnnotationEditor(s => s.dimensionDepthTest);
  const dimensionUnit = useAnnotationEditor(s => s.dimensionUnit);
  const dimensionPrecision = useAnnotationEditor(s => s.dimensionPrecision);
  const dimensionRenderStyle = useMemo<DimensionRenderStyle>(
    () => ({
      lineWidth: dimensionLineWidth,
      textSize: dimensionTextSize,
      arrowSize: dimensionArrowSize,
      textMode: dimensionTextMode,
      terminator: dimensionTerminator,
      depthTest: dimensionDepthTest,
      unit: dimensionUnit,
      precision: dimensionPrecision,
    }),
    [
      dimensionLineWidth,
      dimensionTextSize,
      dimensionArrowSize,
      dimensionTextMode,
      dimensionTerminator,
      dimensionDepthTest,
      dimensionUnit,
      dimensionPrecision,
    ]
  );
  // 가이드 라인 — 치수와 같은 편집 스토어·undo 히스토리를 공유하되 저장은 별도 RPC.
  const {data: serverGuides = []} = useSampleGuides(sampleId);
  const replaceGuidesMutation = useReplaceSampleGuides();
  const storeGuides = useAnnotationEditor(s => s.guides);
  const selectedGuideId = useAnnotationEditor(s => s.selectedGuideId);
  const areGuidesDirty = useAnnotationEditor(s => s.areGuidesDirty);
  const [hoveredGuideId, setHoveredGuideId] = useState<string | null>(null);
  // 가이드 도구가 U 로 순환하는 모드에서 캔버스가 쓰는 kind/axis 를 끌어낸다.
  const [guideMode, setGuideMode] = useState<GuideMode>('axis-x');
  const guideKind: GuideKind = guideMode === 'segment' ? 'segment' : 'axis';
  const guideAxis: GuideAxis =
    guideMode === 'axis-y' ? 'y' : guideMode === 'axis-z' ? 'z' : 'x';
  const showGuides = useAnnotationEditor(s => s.showGuides);
  const guideLineWidth = useAnnotationEditor(s => s.guideLineWidth);
  const guideRenderStyle = useMemo(
    () => ({lineWidth: guideLineWidth}),
    [guideLineWidth]
  );
  const createIssueMutation = useCreateIssue();
  const updateIssueStatusMutation = useUpdateIssueStatus();
  const deleteIssueMutation = useDeleteIssue();
  const replaceMutation = useReplaceAnnotations();
  const updateSampleMutation = useUpdateSample(sampleId);
  const updateStatusMutation = useUpdateSampleStatus(sampleId);
  // 작업 상태 묶음이 없으면 상태를 건드리지 않는다.
  const hasSampleStatus = features.sampleStatus;
  const uploadTextureMutation = useUploadSampleTexture();
  const deleteTextureMutation = useDeleteSampleTexture();
  const uploadThumbnailMutation = useUploadSampleThumbnail();
  const deleteThumbnailMutation = useDeleteSampleThumbnail();
  const uploadOctreeMutation = useUploadSampleOctree();
  const deleteOctreeMutation = useDeleteSampleOctree();
  const createClassMutation = useCreateClass();
  const updateClassMutation = useUpdateClass(editingClass?.id);
  const createTagMetaMutation = useCreateTagMeta();
  const updateTagMetaMutation = useUpdateTagMeta(editingTagMeta?.id);
  const upsertSampleTagMutation = useUpsertSampleTag();
  const removeSampleTagMutation = useRemoveSampleTag();

  // Geometries the 3D editor draws, so the class editor only offers shapes
  // valid here (mirrors the dataset class-manager page for point clouds).
  const allowedClassGeometries = EDITOR_GEOMETRIES;
  // Asked only while an existing class is open in the editor dialog: its
  // annotations across the dataset decide which geometry changes are allowed.
  const {data: classGeometryUsage} = useClassGeometryUsage(
    sample?.dataset_id,
    classEditorOpen && classEditorMode === 'edit' ? editingClass?.id : undefined
  );
  const classGeometryChoices = useMemo(
    () =>
      editingClass
        ? editableGeometries(
            editingClass.geometry_type,
            classGeometryUsage,
            allowedClassGeometries
          )
        : undefined,
    [editingClass, classGeometryUsage, allowedClassGeometries]
  );

  const {
    activeTool,
    activeClassId,
    annotations,
    selectedIds,
    isDirty,
    lastSavedAt,
    setTool,
    setActiveClass,
    addAnnotation,
    updateAnnotation,
    deleteAnnotations,
    reorderAnnotations,
    moveAnnotationsOrder,
    selectAnnotation,
    setSelection,
    clearSelection,
    toggleVisibility,
    toggleLock,
    setLockMany,
    setHiddenMany,
    duplicateSelection,
    markDirty,
    loadAnnotations,
    markSaved,
    loadDimensions,
    addDimension,
    setDimensionGeometry,
    removeDimension,
    updateDimension,
    selectDimension,
    markDimensionsSaved,
    loadGuides,
    addGuide,
    setGuideGeometry,
    removeGuide,
    updateGuide,
    selectGuide,
    markGuidesSaved,
    resetEditor,
    copySelection,
    pasteClipboard,
    cloneFromPrevious,
    showGrid,
    gridOpacity,
    gridHeight,
    objectOpacity,
    showLabels,
    labelTextMode,
    showComments,
    fillMode,
    colorMode,
    setShowGrid,
    setObjectOpacity,
    setShowLabels,
    setShowComments,
  } = useAnnotationEditor();

  const canUndo = useAnnotationEditor(s => s.annotations.length >= 0);

  // 시퀀스: 장면 · 메뉴는 지금 프레임에 보이는 객체(키프레임 + 보간한 가상 객체)를 받는다. 객체 패널 · 시간줄은
  // 모든 키프레임을 받는다. 단일 클라우드는 스토어의 목록 그대로다.
  const frameAnnotations = useMemo(
    () => (isSequence ? annotationsAtFrame(annotations, currentFrame) : annotations),
    [isSequence, annotations, currentFrame]
  );
  // 가상 객체는 스토어에 없다. 지우기 · 잠금 · 숨김 · 클래스 바꾸기는 가상 id 를 걸러 아무것도 하지 않는다(2D 와
  // 같다. 빈 되돌리기 단계를 만들지 않는다). 도형 고치기만 그 프레임의 키프레임을 만든다(`commitTrackedEdit`).
  const realSelectedIds = useMemo(
    () => selectedIds.filter(id => !isVirtualId(id)),
    [selectedIds]
  );
  const materializeKeyframe = useAnnotationEditor(s => s.materializeKeyframe);
  const addKeyframe = useAnnotationEditor(s => s.addKeyframe);
  const removeKeyframe = useAnnotationEditor(s => s.removeKeyframe);
  const mergeIntoTrack = useAnnotationEditor(s => s.mergeIntoTrack);
  const assignToTrack = useAnnotationEditor(s => s.assignToTrack);
  const detachFromTrack = useAnnotationEditor(s => s.detachFromTrack);
  const commitTrackedEdit = useCallback(
    (id: string, geometry: AnnotationGeometry) => {
      const virt = parseVirtualId(id);
      if (virt) {
        materializeKeyframe({trackId: virt.trackId, frame: virt.frame, geometry});
        return;
      }
      updateAnnotation(id, {geometry});
    },
    [materializeKeyframe, updateAnnotation]
  );
  const deleteReal = useCallback(
    (ids: string[]) => {
      const real = ids.filter(id => !isVirtualId(id));
      if (real.length > 0) deleteAnnotations(real);
    },
    [deleteAnnotations]
  );
  const changeClassReal = useCallback(
    (id: string, classId: string) => {
      if (!isVirtualId(id)) updateAnnotation(id, {classId});
    },
    [updateAnnotation]
  );
  const toggleLockReal = useCallback(
    (id: string) => {
      if (!isVirtualId(id)) toggleLock(id);
    },
    [toggleLock]
  );
  const toggleVisibilityReal = useCallback(
    (id: string) => {
      if (!isVirtualId(id)) toggleVisibility(id);
    },
    [toggleVisibility]
  );
  // 고른 트랙(하나만 골랐을 때)의 키프레임 경로. 장면이 점선으로 잇는다.
  const trackPath = useMemo(() => {
    if (!isSequence || selectedIds.length !== 1) return null;
    const trackId = trackOfId(annotations, selectedIds[0]);
    if (!trackId) return null;
    const keys = trackKeyframes(annotations, trackId);
    if (keys.length < 2) return null;
    const points = keys
      .map(a => geometryCenter(a.geometryType, a.geometry))
      .filter((p): p is [number, number, number] => p !== null);
    const color = classes.find(c => c.id === keys[0].classId)?.color ?? '#888888';
    return {points, color};
  }, [isSequence, selectedIds, annotations, classes]);
  // 프레임을 넘기면 고른 트랙이 고른 채로 남는다(그 프레임의 키프레임 · 가상 객체로 바꾼다).
  useEffect(() => {
    if (!isSequence) return;
    const state = useAnnotationEditor.getState();
    const next = followSelection(state.selectedIds, state.annotations, currentFrame);
    if (next !== state.selectedIds) setSelection([...next]);
  }, [isSequence, currentFrame, setSelection]);
  // N: 고른 객체의 트랙에 지금 프레임의 키프레임을 더한다(트랙이 없으면 만든다). 가상 객체면 그 트랙이다.
  const handleAddKeyframe = useCallback(
    (id: string) => {
      const state = useAnnotationEditor.getState();
      const trackId = parseVirtualId(id)?.trackId;
      const sourceId = trackId ? trackKeyframes(state.annotations, trackId)[0]?.id : id;
      if (!sourceId) return;
      const created = addKeyframe(sourceId, state.currentFrame);
      if (created) setSelection([created]);
    },
    [addKeyframe, setSelection]
  );
  // Shift+N: 지금 프레임의 키프레임을 지운다. 구간 안이면 그 자리의 가상 객체를 고른다.
  const handleRemoveKeyframe = useCallback(
    (id: string) => {
      const state = useAnnotationEditor.getState();
      const trackId = trackOfId(state.annotations, id);
      if (!trackId) return;
      const frame = state.currentFrame;
      if (!removeKeyframe(trackId, frame)) return;
      const after = useAnnotationEditor.getState().annotations;
      if (trackFrameState(after, trackId, frame) === 'interpolated') {
        setSelection([virtualId(trackId, frame)]);
      }
    },
    [removeKeyframe, setSelection]
  );
  const handleMergeTrack = useCallback(
    (ids: string[]) => {
      const res = mergeIntoTrack(ids.filter(id => !isVirtualId(id)));
      if (res.ok) toast.success(t('annotate.track.merged', {count: ids.length}));
      else toast.error(t(`annotate.track.mergeError.${res.reason}`));
    },
    [mergeIntoTrack, t]
  );
  const handleDetachTrack = useCallback(
    (ids: string[]) => {
      const real = ids.filter(id => !isVirtualId(id));
      if (real.length === 0) return;
      detachFromTrack(real);
      toast.success(t('annotate.track.detached', {count: real.length}));
    },
    [detachFromTrack, t]
  );
  const handleAssignTrack = useCallback(
    (id: string, trackId: string) => {
      const res = assignToTrack(id, trackId);
      if (res.ok) toast.success(t('annotate.track.assigned'));
      else toast.error(t(`annotate.track.assignError.${res.reason}`));
    },
    [assignToTrack, t]
  );
  const hasClipboard = useAnnotationEditor(s => s.clipboard.length > 0);
  const temporalState = useAnnotationEditor.temporal.getState();

  // 표시가 꺼진 채 도구를 잡으면 그린 결과가 보이지 않으므로, 도구 활성화가
  // 해당 표시 토글을 켠다. 도구가 잡힌 동안 사용자가 다시 끄는 것은 존중한다.
  useEffect(() => {
    const store = useAnnotationEditor.getState();
    if (activeTool === 'dimension' && !store.showDimensions) {
      store.setDimensionDisplay({showDimensions: true});
    } else if (activeTool === 'guide' && !store.showGuides) {
      store.setDimensionDisplay({showGuides: true});
    }
  }, [activeTool]);

  // Restore the dataset's remembered up axis so every sample in a (typically
  // homogeneous) dataset opens with the right orientation.
  useEffect(() => {
    if (!sample?.dataset_id) return;
    const saved = window.localStorage.getItem(
      `cvp.annotate.upAxis.${sample.dataset_id}`
    );
    if (saved === 'y' || saved === 'z') {
      setSceneUpAxis(saved);
    }
  }, [sample?.dataset_id]);

  const handleUpAxisChange = useCallback(
    (axis: 'y' | 'z') => {
      setSceneUpAxis(axis);
      if (sample?.dataset_id) {
        window.localStorage.setItem(`cvp.annotate.upAxis.${sample.dataset_id}`, axis);
      }
    },
    [sample?.dataset_id]
  );

  const handleToggleSegClassVisibility = useCallback((classId: string) => {
    setHiddenSegClassIds(prev =>
      prev.includes(classId) ? prev.filter(id => id !== classId) : [...prev, classId]
    );
  }, []);

  const handleShowOrthoViewsChange = useCallback((show: boolean) => {
    setShowOrthoViews(show);
    window.localStorage.setItem(ORTHO_VIEWS_STORAGE_KEY, show ? '1' : '0');
  }, []);

  const handleContinuousRotationChange = useCallback((enabled: boolean) => {
    setContinuousRotation(enabled);
    window.localStorage.setItem(CONTINUOUS_ROTATION_STORAGE_KEY, enabled ? '1' : '0');
  }, []);

  const handleOrbitPivotModeChange = useCallback((mode: OrbitPivotMode) => {
    setOrbitPivotMode(mode);
    window.localStorage.setItem(ORBIT_PIVOT_MODE_STORAGE_KEY, mode);
  }, []);

  // Painted segmentation instances shaped for the objects panel. Clicking a
  // row targets that object for further painting; clicking it again returns to
  // auto-new-object mode.
  const segInstanceRows = useMemo<SegInstanceRow[]>(
    () =>
      (segStats?.instances ?? []).map(inst => {
        const cls = classes.find(c => c.id === inst.classId);
        return {
          instanceId: inst.instanceId,
          className: cls?.name ?? '',
          color: cls?.color ?? '#888',
          count: inst.count,
        };
      }),
    [segStats, classes]
  );

  // Only instances that actually have painted points highlight in the
  // canvas — a pinned fresh id (no points yet) must not dim the whole cloud.
  const highlightSegInstances = useMemo(
    () =>
      selectedSegInstances.filter(id => segInstanceRows.some(r => r.instanceId === id)),
    [segInstanceRows, selectedSegInstances]
  );

  const handleSelectSegInstance = useCallback(
    (instanceId: number) => {
      const next = activeSegInstance === instanceId ? 0 : instanceId;
      setActiveSegInstance(next);
      setSelectedSegInstances(next === 0 ? [] : [next]);
      // Selecting an instance takes over from any selected object.
      if (next !== 0) clearSelection();
    },
    [activeSegInstance, clearSelection]
  );

  // Ctrl/⌘+click: toggle the row in/out of the multi-selection. The active
  // (painting/properties) instance follows the last row still selected.
  const handleToggleSegInstanceSelected = useCallback(
    (instanceId: number) => {
      const has = selectedSegInstances.includes(instanceId);
      const next = has
        ? selectedSegInstances.filter(id => id !== instanceId)
        : [...selectedSegInstances, instanceId];
      setSelectedSegInstances(next);
      setActiveSegInstance(has ? (next[next.length - 1] ?? 0) : instanceId);
      if (next.length > 0) clearSelection();
    },
    [selectedSegInstances, clearSelection]
  );

  // Merge the multi-selected instances into the lowest id (undoable in the
  // canvas history). The merged object stays selected.
  const handleMergeSegInstances = useCallback(
    (instanceIds: number[]) => {
      const ids = instanceIds.filter(id =>
        segInstanceRows.some(r => r.instanceId === id)
      );
      if (ids.length < 2) return;
      const target = Math.min(...ids);
      const merged = pointCloudCanvasRef.current?.mergeInstances(
        target,
        ids.filter(id => id !== target)
      );
      if (merged) {
        setActiveSegInstance(target);
        setSelectedSegInstances([target]);
      }
    },
    [segInstanceRows]
  );

  // Clear the multi-selection and return to auto-new-object painting mode.
  const handleClearSegInstanceSelection = useCallback(() => {
    setSelectedSegInstances([]);
    setActiveSegInstance(0);
  }, []);

  const handleDeleteSegInstance = useCallback((instanceId: number) => {
    pointCloudCanvasRef.current?.clearInstance(instanceId);
    setActiveSegInstance(prev => (prev === instanceId ? 0 : prev));
    setSelectedSegInstances(prev => prev.filter(id => id !== instanceId));
  }, []);

  const handleCloudLoaded = useCallback((info: PointCloudInfo) => {
    setPointCloudInfo(info);
    // Colorless clouds are unreadable as white-on-dark RGB — default to height.
    if (!info.hasColors) {
      setPointCloudColorMode(m => (m === 'rgb' ? 'height' : m));
    }
    // Per-cloud display state starts fresh.
    setSliceRange([0, 1]);
    setActiveSegInstance(0);
    setSelectedSegInstances([]);
    // The canvas drops its auto-hidden mask with the previous cloud.
    setAutoSegHasHidden(false);
  }, []);

  // 시퀀스의 프레임마다 점 수 · 필드가 다를 수 있다. 표시 상태(자르기 · 인스턴스)는 첫 프레임에서만 새로 한다.
  const handleFrameMounted = useCallback((_index: number, info: PointCloudInfo) => {
    setPointCloudInfo(info);
  }, []);

  // point_segmentation annotations live in the 3D canvas labels buffer, not the
  // store; split them out so each side gets only what it renders.
  const segmentationItems = useMemo<SegmentationEntry[]>(
    () =>
      (serverAnnotations ?? [])
        .filter(a => a.geometry_type === 'point_segmentation')
        .map(a => ({
          classId: a.class_id,
          geometry: a.geometry as PointSegmentationGeometry,
        })),
    [serverAnnotations]
  );

  // 시퀀스의 점 분할은 프레임마다 따로다(docs/guides/host-port.md "시퀀스").
  // - 받은 행: 프레임별로 나눠 둔다. 가지 않은(칠하지 않은) 프레임은 저장 때 받은 그대로 싣는다
  // - 칠한 프레임: 캔버스가 그 프레임을 떠날 때 내보낸 분할을 `frameSegs` 에 둔다
  // - 캔버스는 보이는 프레임의 것(칠한 것, 없으면 받은 것)을 받는다
  const serverSegsByFrame = useMemo(() => {
    const byFrame = new Map<number | null, SegmentationEntry[]>();
    if (!isSequence) return byFrame;
    for (const a of serverAnnotations ?? []) {
      if (a.geometry_type !== 'point_segmentation') continue;
      const list = byFrame.get(a.frame_index) ?? [];
      list.push({
        classId: a.class_id,
        geometry: a.geometry as PointSegmentationGeometry,
      });
      byFrame.set(a.frame_index, list);
    }
    return byFrame;
  }, [isSequence, serverAnnotations]);
  const [frameSegs, setFrameSegs] = useState<ReadonlyMap<number, SegmentationEntry[]>>(
    () => new Map()
  );
  // 칠했지만 아직 떠나지 않은 프레임(시간줄의 "점 분할" 줄이 바로 보이게).
  const [paintedFrames, setPaintedFrames] = useState<ReadonlySet<number>>(
    () => new Set()
  );
  useEffect(() => {
    setFrameSegs(new Map());
    setPaintedFrames(new Set());
  }, [sampleId]);
  const shownFrameIndex = isSequence ? (sequenceFrames.frame?.index ?? null) : null;
  const shownFrameIndexRef = useRef(shownFrameIndex);
  shownFrameIndexRef.current = shownFrameIndex;
  const canvasSegmentation = useMemo<SegmentationEntry[]>(() => {
    if (!isSequence) return segmentationItems;
    if (shownFrameIndex === null) return [];
    return (
      frameSegs.get(shownFrameIndex) ?? serverSegsByFrame.get(shownFrameIndex) ?? []
    );
  }, [isSequence, segmentationItems, shownFrameIndex, frameSegs, serverSegsByFrame]);
  const handleFrameLeave = useCallback(
    (index: number, segmentation: SegmentationEntry[]) => {
      setFrameSegs(prev => new Map(prev).set(index, segmentation));
      setPaintedFrames(prev => {
        if (!prev.has(index)) return prev;
        const next = new Set(prev);
        next.delete(index);
        return next;
      });
    },
    []
  );
  // 칠하면 저장할 것이 생긴다. 시퀀스면 그 프레임을 칠한 프레임으로 두고, 재생 중이면 멈춘다.
  const handleSegmentationChange = useCallback(() => {
    markDirty();
    const shown = shownFrameIndexRef.current;
    if (shown === null) return;
    setPaintedFrames(prev => (prev.has(shown) ? prev : new Set(prev).add(shown)));
    if (useAnnotationEditor.getState().isPlaying) setIsPlaying(false);
  }, [markDirty, setIsPlaying]);
  const segmentationFrames = useMemo(() => {
    if (!isSequence) return [];
    const frames = new Set<number>();
    for (const [frame, segs] of serverSegsByFrame) {
      if (frame !== null && segs.length > 0 && !frameSegs.has(frame)) frames.add(frame);
    }
    for (const [frame, segs] of frameSegs) if (segs.length > 0) frames.add(frame);
    for (const frame of paintedFrames) frames.add(frame);
    return [...frames].sort((a, b) => a - b);
  }, [isSequence, serverSegsByFrame, frameSegs, paintedFrames]);

  // Rows whose geometry the 3D editor does not draw. They stay out of the store
  // and go back unchanged on save, since a save replaces the sample's whole
  // annotation set.
  const keptItems = useRef<ReplaceAnnotationsItem[]>([]);
  const loadServerRows = useCallback(
    (rows: readonly AnnotationRow[]) => {
      keptItems.current = rows.filter(row => !isEditableRow(row)).map(keptSaveItem);
      loadAnnotations(rows.filter(isStoreRow));
    },
    [loadAnnotations]
  );

  // Load annotations into editor store — only once per sampleId+server-data refetch.
  const loadedKey = useRef<string | null>(null);
  useEffect(() => {
    if (!serverAnnotations || !sampleId) return;
    const key = `${sampleId}:${serverAnnotations.map(a => a.id).join(',')}`;
    if (loadedKey.current === key) return;
    loadedKey.current = key;
    loadServerRows(serverAnnotations);
  }, [serverAnnotations, sampleId, loadServerRows]);

  // Default active class
  useEffect(() => {
    if (!activeClassId && classes.length > 0) {
      setActiveClass(classes[0].id);
    }
  }, [classes, activeClassId, setActiveClass]);

  // Reset editor on sample change. Also clear loadedKey so the load effect
  // re-runs afterwards — otherwise the guard would treat the already-cleared
  // store as still loaded and skip reloading (notably under StrictMode, whose
  // mount→cleanup→mount cycle wipes the store right after the first load).
  useEffect(() => {
    return () => {
      resetEditor();
      loadedKey.current = null;
      setSelectedIssueId(null);
      setCommentDraft(null);
    };
  }, [sampleId, resetEditor]);

  // Fetch the point cloud (authenticated) as an ArrayBuffer fed directly into
  // PointCloudCanvas.
  useEffect(() => {
    // 시퀀스는 원본 하나를 받지 않는다. 프레임은 useSequenceFrames 가 읽는다.
    if (!sample || sample.sample_type !== 'point_cloud' || sequenceRouted) {
      setPointCloudBuffer(null);
      setPointCloudOctreeSource(null);
      setPointCloudProgress(null);
      return;
    }
    let cancelled = false;
    setPointCloudProgress(null);
    setMediaError(false);
    async function load() {
      // Clouds with a CVPO octree stream node-by-node (Range) instead of
      // downloading the original — the canvas opens instantly at coarse LOD.
      // The user can switch the open sample to full-file load (for editing).
      if (shouldStreamOctree(sample!) && fullLoadSampleId !== sample!.id) {
        if (!cancelled) {
          setPointCloudOctreeSource({
            url: octreeUrl(sample!.dataset_id, sample!.id),
          });
          setPointCloudBuffer(null);
        }
        return;
      }
      if (!cancelled) setPointCloudOctreeSource(null);
      // Served from the LRU cache instantly when the neighbour was prefetched.
      const blob = await getSampleContent(sample!.dataset_id, sample!.id, progress => {
        if (!cancelled) setPointCloudProgress(progress);
      }).catch(() => null);
      if (cancelled) return;
      if (!blob) {
        setMediaError(true);
        return;
      }
      const buffer = await blob.arrayBuffer();
      if (!cancelled) setPointCloudBuffer(buffer);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [
    sample,
    mediaReloadKey,
    fullLoadSampleId,
    getSampleContent,
    octreeUrl,
    sequenceRouted,
  ]);

  // Streaming LOD renders rgb/height/intensity only — label needs the painted
  // segmentation buffers and texture needs UVs, both full-load-only. Snap back.
  useEffect(() => {
    if (
      pointCloudOctreeSource &&
      (pointCloudColorMode === 'label' || pointCloudColorMode === 'texture')
    ) {
      setPointCloudColorMode('rgb');
    }
  }, [pointCloudOctreeSource, pointCloudColorMode]);

  // Fetch the point cloud's texture attachment (recorded in metadata.texture)
  // as an object URL for the sidebar preview plus an ImageBitmap for the
  // canvas texture color view. Absence is normal — both stay null.
  const textureMeta =
    sample?.sample_type === 'point_cloud' ? sampleTextureMeta(sample.metadata) : null;
  const sampleIdForTexture = sample?.id;
  const datasetIdForTexture = sample?.dataset_id;
  const textureStorageKey = textureMeta?.storage_key ?? null;
  useEffect(() => {
    setTextureUrl(null);
    setTextureBitmap(null);
    if (!sampleIdForTexture || !datasetIdForTexture || !textureStorageKey) {
      return;
    }
    let cancelled = false;
    let createdUrl: string | null = null;
    let createdBitmap: ImageBitmap | null = null;
    (async () => {
      const blob = await getSampleTexture(
        datasetIdForTexture,
        sampleIdForTexture
      ).catch(() => null);
      if (!blob || cancelled) return;
      createdBitmap =
        typeof createImageBitmap === 'function'
          ? await createImageBitmap(blob).catch(() => null)
          : null;
      if (cancelled) {
        createdBitmap?.close();
        return;
      }
      createdUrl = URL.createObjectURL(blob);
      setTextureUrl(createdUrl);
      setTextureBitmap(createdBitmap);
    })();
    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
      createdBitmap?.close();
    };
  }, [sampleIdForTexture, datasetIdForTexture, textureStorageKey, getSampleTexture]);

  // Drop / pick an image to attach (or replace) this point cloud's texture.
  // Attaches to the open sample directly, so the file name need not match.
  const handleTextureFile = useCallback(
    async (file: File) => {
      if (!sampleIdForTexture || !datasetIdForTexture) return;
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      if (!TEXTURE_UPLOAD_EXTS.includes(ext)) {
        setTextureError(t('annotate.texture.wrongType'));
        return;
      }
      setTextureError(null);
      setTextureUploading(true);
      try {
        await uploadTextureMutation.mutateAsync({
          datasetId: datasetIdForTexture,
          file,
          sampleId: sampleIdForTexture,
        });
        // The sample query invalidation refreshes metadata.texture, which
        // re-runs the fetch effect and repaints the preview/bitmap.
      } catch (err) {
        setTextureError(errorText(err));
      } finally {
        setTextureUploading(false);
      }
    },
    [sampleIdForTexture, datasetIdForTexture, uploadTextureMutation, t, errorText]
  );

  // Detach the current texture. The sample query invalidation clears
  // metadata.texture, re-running the fetch effect to drop the preview/bitmap
  // (and the color view falls back to rgb on its own).
  const handleRemoveTexture = useCallback(async () => {
    if (!sampleIdForTexture || !datasetIdForTexture) return;
    setTextureError(null);
    setTextureUploading(true);
    try {
      await deleteTextureMutation.mutateAsync({
        datasetId: datasetIdForTexture,
        sampleId: sampleIdForTexture,
      });
    } catch (err) {
      setTextureError(errorText(err));
    } finally {
      setTextureUploading(false);
    }
  }, [sampleIdForTexture, datasetIdForTexture, deleteTextureMutation, errorText]);

  // Derived save state — no effect needed. 치수선 · 가이드만 바뀌어도 저장할 것이 있다.
  const hasUnsaved = isDirty || areDimensionsDirty || areGuidesDirty;
  const saveState: 'clean' | 'dirty' | 'saving' | 'saved' = isSaving
    ? 'saving'
    : hasUnsaved
      ? 'dirty'
      : lastSaveOk
        ? 'saved'
        : 'clean';

  // Sample navigation
  const siblingIds = useMemo(
    () => siblingSamples?.map(s => s.id) ?? [],
    [siblingSamples]
  );
  const currentIndex = sampleId ? siblingIds.indexOf(sampleId) : -1;
  const hasPrevious = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < siblingIds.length - 1;
  const position =
    currentIndex >= 0 && siblingIds.length > 0
      ? `${currentIndex + 1} / ${siblingIds.length}`
      : undefined;

  const handleGoPrevious = useCallback(() => {
    if (hasPrevious) {
      onOpenSample(siblingIds[currentIndex - 1]);
    }
  }, [hasPrevious, currentIndex, siblingIds, onOpenSample]);

  const handleGoNext = useCallback(() => {
    if (hasNext) {
      onOpenSample(siblingIds[currentIndex + 1]);
    }
  }, [hasNext, currentIndex, siblingIds, onOpenSample]);

  // Prefetch adjacent samples (metadata, annotations, content) so navigating
  // with [ / ] feels instant — the caches are warm before the route changes.
  useEffect(() => {
    if (!sample || currentIndex < 0) return;
    const datasetId = sample.dataset_id;
    const neighborIds = [
      siblingIds[currentIndex - 1],
      siblingIds[currentIndex + 1],
    ].filter((id): id is string => !!id);
    if (neighborIds.length === 0) return;
    let cancelled = false;
    // 다음 · 이전 샘플의 내용을 미리 받아 둔다. 한 틱 미뤄 지금 화면의 요청이 먼저 나가게 한다.
    void Promise.resolve().then(() => {
      if (cancelled) return;
      for (const id of neighborIds) {
        prefetchNeighbor(datasetId, id);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [sample, currentIndex, siblingIds, prefetchNeighbor]);

  // Clone every object from the previous sample into the current one
  // (Ctrl/Cmd+Shift+V) — mirrors Supervisely's "duplicate from previous image"
  // for sequential frames.
  const handleCloneFromPrevious = useCallback(async () => {
    // 시퀀스는 샘플 하나가 프레임 여럿이다. 이전 샘플의 객체는 맞는 프레임이 없다.
    if (!hasPrevious || isSequence) return;
    const prevId = siblingIds[currentIndex - 1];
    if (!prevId) return;
    // Segmentation belongs to the previous cloud's points, and rows the 3D
    // editor does not draw stay with their own sample.
    const data = (await fetchAnnotations(prevId).catch(() => null))?.filter(isStoreRow);
    if (!data || data.length === 0) return;
    cloneFromPrevious(data);
  }, [
    hasPrevious,
    isSequence,
    siblingIds,
    currentIndex,
    cloneFromPrevious,
    fetchAnnotations,
  ]);

  // Read through a ref so the handler below stays referentially stable — it is
  // handed to the memoized canvas, which must not re-render on every selection
  // change.
  const selectedIdsRef = useRef(selectedIds);
  selectedIdsRef.current = selectedIds;

  // Open the canvas right-click menu, selecting the object under the cursor so
  // the menu's actions (lock/hide/delete/…) apply to it.
  const handleCanvasContextMenu = useCallback(
    (info: CanvasContextMenuState) => {
      // Right-clicking an object selects it — but only when it isn't already
      // part of the selection. Otherwise right-clicking one of several selected
      // objects would collapse the selection to that one, putting the actions
      // that operate on a group (merge, batch delete) out of reach.
      if (info.annotationId && !selectedIdsRef.current.includes(info.annotationId)) {
        setSelection([info.annotationId]);
        // Same exclusivity as a left-click select: an object takes over from a
        // highlighted point-cloud instance.
        setActiveSegInstance(0);
      }
      setContextMenu(info);
    },
    [setSelection]
  );

  // Right-clicking an object row opens the same menu the canvas does. There is
  // no cursor position in the scene, so paste falls back to its stack offset.
  const handleObjectRowContextMenu = useCallback(
    (id: string, e: React.MouseEvent) => {
      handleCanvasContextMenu({x: e.clientX, y: e.clientY, annotationId: id});
    },
    [handleCanvasContextMenu]
  );

  // PowerPoint's Arrange commands, driven from either context menu. Right-click
  // selects the object under the cursor, so the selection is the operand.
  const handleArrange = useCallback(
    (mode: 'front' | 'forward' | 'backward' | 'back') => {
      const ids = selectedIdsRef.current;
      if (ids.length > 0) moveAnnotationsOrder(ids, mode);
    },
    [moveAnnotationsOrder]
  );

  // Comment tool dropped a pin: stash its picked world point until the inline
  // composer is submitted. Further clicks are ignored while a draft composer is
  // already open, so clicking the scene doesn't drop a second pin.
  const handlePlaceCommentDraft = useCallback((x: number, y: number, z: number) => {
    setCommentDraft(prev => prev ?? {x, y, z});
  }, []);

  const handleSubmitCommentDraft = useCallback(
    (body: string) => {
      if (!sampleId || !commentDraft) return;
      createIssueMutation.mutate(
        {
          sampleId,
          posX: commentDraft.x,
          posY: commentDraft.y,
          posZ: commentDraft.z,
          body,
          // 시퀀스의 이슈는 만든 프레임에 붙는다.
          frameIndex: isSequence ? useAnnotationEditor.getState().currentFrame : null,
        },
        {
          onSuccess: created => {
            setCommentDraft(null);
            setTool('select');
            setSidebarTab('issues');
            if (created) setSelectedIssueId(created.id);
          },
        }
      );
    },
    [sampleId, commentDraft, createIssueMutation, setTool, isSequence]
  );

  const handleCancelCommentDraft = useCallback(() => setCommentDraft(null), []);

  // Selecting an issue (from a pin or the list) reveals the Issues tab and, in
  // a sequence, seeks to the frame the pin lives on.
  const handleSelectIssue = useCallback(
    (id: string | null) => {
      setSelectedIssueId(id);
      if (!id) return;
      // A comment pin and an object selection are mutually exclusive.
      clearSelection();
      setSidebarTab('issues');
      const issue = issues.find(i => i.id === id);
      if (isSequence && issue && issue.frame_index !== null) {
        setIsPlaying(false);
        setCurrentFrame(issue.frame_index);
      }
    },
    [clearSelection, issues, isSequence, setIsPlaying, setCurrentFrame]
  );
  // 시퀀스에서 장면에는 지금 프레임의 이슈만 보인다. 프레임이 없는 이슈는 모든 프레임에 보인다.
  const sceneIssues = useMemo(
    () =>
      isSequence
        ? issues.filter(i => i.frame_index === null || i.frame_index === currentFrame)
        : issues,
    [issues, isSequence, currentFrame]
  );

  // Selecting any object (from the canvas, list, rubber-band, or select-all)
  // drops a lingering comment-pin selection and deselects a highlighted
  // point-cloud instance, so only one thing reads as selected.
  useEffect(() => {
    if (selectedIds.length > 0) {
      setSelectedIssueId(null);
      setActiveSegInstance(0);
      setSelectedSegInstances([]);
    }
  }, [selectedIds]);

  const handleSetIssueStatus = useCallback(
    (id: string, status: IssueStatus) =>
      updateIssueStatusMutation.mutate({issueId: id, status}),
    [updateIssueStatusMutation]
  );

  const handleDeleteIssue = useCallback(
    (id: string) => {
      deleteIssueMutation.mutate({issueId: id});
      setSelectedIssueId(prev => (prev === id ? null : prev));
    },
    [deleteIssueMutation]
  );

  // Classes tab: create / edit a class via the shared ClassEditorDialog.
  const handleOpenCreateClass = useCallback(() => {
    setEditingClass(null);
    setClassEditorMode('create');
    // The default form already pre-selects the cuboid geometry.
    setClassEditorForm(DEFAULT_QUICK_CLASS_FORM);
    setClassEditorOpen(true);
  }, []);

  const handleOpenEditClass = useCallback((cls: ClassDef) => {
    setEditingClass(cls);
    setClassEditorMode('edit');
    setClassEditorForm({
      name: cls.name,
      color: cls.color,
      geometryType: cls.geometry_type,
      hotkey: cls.hotkey ?? '',
      keypointPresetId: null,
    });
    setClassEditorOpen(true);
  }, []);

  const handleClassEditorSubmit = useCallback(async () => {
    const datasetId = sample?.dataset_id;
    if (!datasetId || !classEditorForm.name.trim()) return;
    const isKeypoint = classEditorForm.geometryType === 'keypoints_3d';
    const preset = isKeypoint
      ? (keypointPresets ?? []).find(p => p.id === classEditorForm.keypointPresetId)
      : undefined;
    const payload = {
      name: classEditorForm.name.trim(),
      color: classEditorForm.color,
      geometryType: classEditorForm.geometryType,
      hotkey: classEditorForm.hotkey.trim() || null,
      ...(preset ? {settings: skeletonSettingsFromPreset(preset)} : {}),
    };
    try {
      if (classEditorMode === 'edit' && editingClass) {
        await updateClassMutation.mutateAsync(payload);
      } else {
        const created = await createClassMutation.mutateAsync({datasetId, ...payload});
        if (created) setActiveClass(created.id);
      }
    } catch (err) {
      // Keep the dialog open so the edit is not lost — e.g. a geometry change
      // the server refused because labels drawn since no longer fit it.
      toast.error(t('classManager.saveError', {message: errorText(err)}));
      return;
    }
    setClassEditorOpen(false);
    setEditingClass(null);
  }, [
    t,
    sample?.dataset_id,
    classEditorForm,
    classEditorMode,
    editingClass,
    keypointPresets,
    updateClassMutation,
    createClassMutation,
    setActiveClass,
    errorText,
  ]);

  // Tags tab: create / edit a tag definition (tag meta).
  const handleOpenCreateTagMeta = useCallback(() => {
    setEditingTagMeta(null);
    setTagMetaMode('create');
    setTagMetaOpen(true);
  }, []);

  const handleOpenEditTagMeta = useCallback((meta: TagMeta) => {
    setEditingTagMeta(meta);
    setTagMetaMode('edit');
    setTagMetaOpen(true);
  }, []);

  const handleTagMetaSubmit = useCallback(
    async (payload: TagMetaPayload) => {
      const datasetId = sample?.dataset_id;
      if (!datasetId) return;
      if (tagMetaMode === 'edit' && editingTagMeta) {
        await updateTagMetaMutation.mutateAsync(payload);
      } else {
        await createTagMetaMutation.mutateAsync({datasetId, ...payload});
      }
      setTagMetaOpen(false);
      setEditingTagMeta(null);
    },
    [
      sample?.dataset_id,
      tagMetaMode,
      editingTagMeta,
      updateTagMetaMutation,
      createTagMetaMutation,
    ]
  );

  const toEditorItem = useCallback(
    (a: EditorAnnotation) => ({
      classId: a.classId,
      geometryType: a.geometryType,
      geometry: a.geometry,
      isLocked: a.isLocked,
      isHidden: a.isHidden,
      frameIndex: a.frameIndex ?? null,
      trackId: a.trackId ?? null,
    }),
    []
  );

  // Assemble the exact item list handleSave persists (store objects, point-cloud
  // segmentation pulled from the 3D canvas, and the rows kept aside on load).
  // Reused by the raw-data preview so it mirrors what would actually be written.
  const collectSaveItems = useCallback((): ReplaceAnnotationsItem[] => {
    const items: ReplaceAnnotationsItem[] = annotations.map(toEditorItem);
    const pushSegs = (
      segs: readonly SegmentationEntry[],
      frameIndex: number | null
    ) => {
      for (const seg of segs) {
        items.push({
          classId: seg.classId,
          geometryType: 'point_segmentation' as const,
          geometry: seg.geometry,
          isLocked: false,
          isHidden: false,
          frameIndex,
          trackId: null,
        });
      }
    };
    const canvasHandle = pointCloudCanvasRef.current;
    if (!isSequence) {
      // Point-cloud segmentation lives in the 3D canvas (per-point labels), not
      // the store; collect it as point_segmentation items at save time.
      pushSegs(canvasHandle?.exportSegmentation() ?? [], null);
      return [...items, ...keptItems.current];
    }
    // 시퀀스: 받은 것 위에 칠한 프레임을 덮고, 지금 프레임에서 칠한 것은 캔버스에서 바로 내보낸다.
    const byFrame = new Map<number | null, readonly SegmentationEntry[]>(
      serverSegsByFrame
    );
    for (const [frame, segs] of frameSegs) byFrame.set(frame, segs);
    const shown = shownFrameIndexRef.current;
    if (shown !== null && canvasHandle?.segmentationChanged()) {
      byFrame.set(shown, canvasHandle.exportSegmentation());
    }
    const frames = [...byFrame.keys()].sort((a, b) => (a ?? -1) - (b ?? -1));
    for (const frame of frames) pushSegs(byFrame.get(frame) ?? [], frame);
    return [...items, ...keptItems.current];
  }, [annotations, toEditorItem, isSequence, serverSegsByFrame, frameSegs]);

  const handleShowRawData = useCallback(() => {
    setRawItems(collectSaveItems());
    setRawDataOpen(true);
  }, [collectSaveItems]);

  // 치수선 · 가이드 저장. 아래(CAD dimensions)에서 정의하므로 저장 단추 · Ctrl+S 는 이 ref 로 부른다. 그러지
  // 않으면 둘은 자동 저장(30초)을 기다리고, 그 전에 샘플을 떠나면 사라진다.
  const saveSideRowsRef = useRef<() => Promise<void>>(() => Promise.resolve());

  const handleSave = useCallback(async () => {
    // 잠긴 데이터셋은 Worker 가 423 으로 거절한다. 단축키(Ctrl+S)도 여기서 멈춘다.
    if (!sampleId || !writable) return;
    setIsSaving(true);
    try {
      const items = collectSaveItems();
      const [saved] = await Promise.all([
        replaceMutation.mutateAsync({sampleId, items}),
        saveSideRowsRef.current(),
      ]);
      keptItems.current = saved.filter(s => !isEditableRow(s)).map(keptSaveItem);
      // Segmentation is re-painted from the canvas labels, so keep it out of the
      // store to avoid it being mis-rendered as a regular object.
      const asEditor: EditorAnnotation[] = saved.filter(isStoreRow).map(s => ({
        id: s.id,
        serverId: s.id,
        classId: s.class_id,
        geometryType: s.geometry_type,
        geometry: s.geometry,
        isLocked: s.is_locked,
        isHidden: s.is_hidden,
        frameIndex: s.frame_index,
        trackId: s.track_id,
      }));
      markSaved(Date.now(), asEditor);
      setLastSaveOk(true);
      setSaveError(null);
    } catch (err) {
      setLastSaveOk(false);
      setSaveError(saveErrorKind(err));
    } finally {
      setIsSaving(false);
    }
  }, [sampleId, writable, collectSaveItems, replaceMutation, markSaved, saveErrorKind]);

  const handleStatusChange = useCallback(
    (status: SampleStatus) => updateStatusMutation.mutate({status}),
    [updateStatusMutation]
  );

  // --- CAD dimensions --------------------------------------------------------

  // Server rows into the editor store, once per sample. Keyed on the id list so
  // a refetch that returns the same set doesn't wipe in-flight local edits.
  const loadedDimensionsKey = useRef<string | null>(null);
  useEffect(() => {
    if (!sampleId) return;
    const key = `${sampleId}:${serverDimensions.map(d => d.id).join(',')}`;
    if (loadedDimensionsKey.current === key) return;
    loadedDimensionsKey.current = key;
    loadDimensions(serverDimensions);
  }, [sampleId, serverDimensions, loadDimensions]);

  const handleSaveDimensions = useCallback(async () => {
    if (!sampleId) return;
    try {
      const saved = await replaceDimensionsMutation.mutateAsync({
        sampleId,
        items: storeDimensions.map(d => ({
          kind: d.kind,
          geometry: d.geometry,
          label: d.label,
          is_hidden: d.isHidden,
          is_locked: d.isLocked,
        })),
      });
      // Batch replacement reissues every row id, so adopt what came back rather
      // than trying to reconcile the local ids.
      loadedDimensionsKey.current = `${sampleId}:${saved.map(d => d.id).join(',')}`;
      markDimensionsSaved(
        saved.map(d => ({
          id: d.id,
          serverId: d.id,
          kind: d.kind,
          geometry: d.geometry,
          label: d.label,
          isLocked: d.is_locked,
          isHidden: d.is_hidden,
        }))
      );
    } catch {
      // Leave the dirty flag up so the next autosave tick retries.
    }
  }, [sampleId, storeDimensions, replaceDimensionsMutation, markDimensionsSaved]);

  useEffect(() => {
    if (!areDimensionsDirty) return;
    const timer = setTimeout(() => {
      void handleSaveDimensions();
    }, AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [areDimensionsDirty, handleSaveDimensions]);

  const handleAddDimension = useCallback(
    (kind: DimensionKind, geometry: DimensionGeometry) => {
      addDimension(kind, geometry);
    },
    [addDimension]
  );

  const handleUpdateDimension = useCallback(
    (id: string, geometry: DimensionGeometry) => {
      setDimensionGeometry(id, geometry);
    },
    [setDimensionGeometry]
  );

  // Guide lines follow the same load / autosave / add flow as dimensions but use
  // their own RPC. Loading is keyed by the server id set so a refetch that
  // returns the same guides doesn't wipe in-flight local edits.
  const loadedGuidesKey = useRef<string | null>(null);
  useEffect(() => {
    if (!sampleId) return;
    const key = `${sampleId}:${serverGuides.map(g => g.id).join(',')}`;
    if (loadedGuidesKey.current === key) return;
    loadedGuidesKey.current = key;
    loadGuides(serverGuides);
  }, [sampleId, serverGuides, loadGuides]);

  const handleSaveGuides = useCallback(async () => {
    if (!sampleId) return;
    try {
      const saved = await replaceGuidesMutation.mutateAsync({
        sampleId,
        items: storeGuides.map(g => ({
          kind: g.kind,
          geometry: g.geometry,
          label: g.label,
          is_hidden: g.isHidden,
          is_locked: g.isLocked,
        })),
      });
      loadedGuidesKey.current = `${sampleId}:${saved.map(g => g.id).join(',')}`;
      markGuidesSaved(
        saved.map(g => ({
          id: g.id,
          serverId: g.id,
          kind: g.kind,
          geometry: g.geometry,
          label: g.label,
          isLocked: g.is_locked,
          isHidden: g.is_hidden,
        }))
      );
    } catch {
      // Leave the dirty flag up so the next autosave tick retries.
    }
  }, [sampleId, storeGuides, replaceGuidesMutation, markGuidesSaved]);

  useEffect(() => {
    if (!areGuidesDirty) return;
    const timer = setTimeout(() => {
      void handleSaveGuides();
    }, AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [areGuidesDirty, handleSaveGuides]);

  // 저장 단추 · Ctrl+S 가 바뀐 치수선 · 가이드를 함께 저장한다(handleSave 의 saveSideRowsRef).
  useEffect(() => {
    saveSideRowsRef.current = async () => {
      const {areDimensionsDirty: dims, areGuidesDirty: guides} =
        useAnnotationEditor.getState();
      await Promise.all([
        dims ? handleSaveDimensions() : undefined,
        guides ? handleSaveGuides() : undefined,
      ]);
    };
  }, [handleSaveDimensions, handleSaveGuides]);

  const handleAddGuide = useCallback(
    (kind: GuideKind, geometry: GuideGeometry) => {
      addGuide(kind, geometry);
    },
    [addGuide]
  );

  // Reload the server's annotations into the editor, discarding local edits —
  // the recovery path when a save fails or conflicts with another session.
  const handleReloadAnnotations = useCallback(async () => {
    if (!sampleId) return;
    const data = await fetchAnnotations(sampleId).catch(() => null);
    if (!data) return;
    loadedKey.current = `${sampleId}:${data.map(a => a.id).join(',')}`;
    loadServerRows(data);
    setSaveError(null);
    setLastSaveOk(false);
    void refreshAnnotations(sampleId);
  }, [sampleId, loadServerRows, fetchAnnotations, refreshAnnotations]);

  // Auto-save
  useEffect(() => {
    if (!isDirty) return;
    const timer = setTimeout(() => {
      void handleSave();
    }, AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [isDirty, handleSave]);

  // First edit on an untouched sample advances its status to in_progress (once).
  const statusBumpedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!hasSampleStatus || !sampleId || !sample) return;
    if (
      isDirty &&
      sample.status === 'unlabeled' &&
      statusBumpedRef.current !== sampleId
    ) {
      statusBumpedRef.current = sampleId;
      updateStatusMutation.mutate({status: 'in_progress'});
    }
  }, [hasSampleStatus, isDirty, sample, sampleId, updateStatusMutation]);

  // Switch tools from the toolbar or keyboard. Picking a geometry tool with no
  // matching class opens the quick add-class flow (geometry locked); otherwise
  // it ensures the active class can draw that tool's shape.
  const handleToolChange = useCallback(
    (tool: EditorTool) => {
      // Segmentation tools paint with a point_segmentation class. With none
      // defined, prompt to create one (geometry locked) just like the shape tools;
      // otherwise pick the first compatible class and reveal label colors so
      // paints are visible.
      if (tool === 'segment-lasso' || tool === 'segment-rect') {
        // Streaming LOD is view-only — the sidebar shows these disabled, and
        // this guard also swallows their keyboard shortcuts.
        if (pointCloudOctreeSource) {
          return;
        }
        const compatible = classes.filter(c =>
          classMatchesGeometry(c, 'point_segmentation')
        );
        if (compatible.length === 0) {
          setPreviousTool(activeTool);
          setPendingClassTool(tool);
          setQuickClassForm({
            ...DEFAULT_QUICK_CLASS_FORM,
            geometryType: 'point_segmentation',
          });
          setClassDialogOpen(true);
          return;
        }
        setTool(tool);
        setPointCloudColorMode('label');
        if (!compatible.some(c => c.id === activeClassId)) {
          setActiveClass(compatible[0].id);
        }
        return;
      }
      const geom = toolGeometry(tool);
      // select / pan have no geometry — switch directly.
      if (!geom) {
        setTool(tool);
        return;
      }
      const compatible = classes.filter(c => classMatchesGeometry(c, geom));
      if (compatible.length === 0) {
        // No class supports this geometry → prompt to create one with the
        // geometry locked. Remember the current tool to restore on cancel.
        setPreviousTool(activeTool);
        setPendingClassTool(tool);
        setQuickClassForm({...DEFAULT_QUICK_CLASS_FORM, geometryType: geom});
        setClassDialogOpen(true);
        return;
      }
      setTool(tool);
      // Keep the active class only if it can draw this tool's shape.
      if (!compatible.some(c => c.id === activeClassId)) {
        setActiveClass(compatible[0].id);
      }
    },
    [
      classes,
      activeClassId,
      activeTool,
      setTool,
      setActiveClass,
      setPointCloudColorMode,
      pointCloudOctreeSource,
    ]
  );

  // A classification class carries no shape — picking it labels the sample
  // instead of arming a draw tool. Re-picking a labeled class removes it, and
  // several classification labels may coexist (multi-label is always allowed).
  // Sample-scoped by design: no frame index.
  const toggleSampleLabel = useCallback(
    (classId: string) => {
      const existing = annotations.find(
        a => a.geometryType === 'classification' && a.classId === classId
      );
      if (existing) {
        deleteAnnotations([existing.id]);
        return;
      }
      addAnnotation({
        classId,
        geometryType: 'classification',
        geometry: {},
      });
    },
    [annotations, addAnnotation, deleteAnnotations]
  );

  // classification classes labeling this sample — drives the Classes panel's
  // checked rows.
  const labeledClassIds = useMemo(
    () =>
      annotations.filter(a => a.geometryType === 'classification').map(a => a.classId),
    [annotations]
  );

  // Entering streaming mode with a segmentation tool active (e.g. after the
  // full-load → streaming switch) drops back to select.
  useEffect(() => {
    if (
      pointCloudOctreeSource &&
      (activeTool === 'segment-lasso' || activeTool === 'segment-rect')
    ) {
      setTool('select');
    }
  }, [pointCloudOctreeSource, activeTool, setTool]);

  // Paint the points inside the selected cuboid as one segmentation instance,
  // then reveal label colors so the result is visible. Toasts explain the
  // no-op cases (no point_segmentation class, empty box).
  const handlePaintCuboidPoints = useCallback(() => {
    const result = pointCloudCanvasRef.current?.paintSelectedCuboidPoints();
    if (!result) return;
    if (result.status !== 'ok') {
      if (result.status === 'no_class') {
        toast.error(t('annotate.cuboidActions.paintNoClass'));
      } else if (result.status === 'no_points') {
        toast.error(t('annotate.cuboidActions.paintNoPoints'));
      }
      return;
    }
    setPointCloudColorMode('label');
    toast.success(
      t('annotate.cuboidActions.paintDone', {
        count: result.painted,
        instance: result.instanceId,
      })
    );
  }, [t, setPointCloudColorMode]);
  const handlePaintCuboidPointsRef = useRef(handlePaintCuboidPoints);
  handlePaintCuboidPointsRef.current = handlePaintCuboidPoints;

  // Keyboard shortcuts
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const isMeta = e.ctrlKey || e.metaKey;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      // 시퀀스의 재생 · 프레임 이동. 단일 클라우드에서는 잡지 않는다(preventDefault 도 하지 않는다).
      if (isSequence && !isMeta && !e.altKey) {
        const {currentFrame: frame, totalFrames} = useAnnotationEditor.getState();
        const last = Math.max(0, totalFrames - 1);
        const seek =
          e.key === 'ArrowLeft'
            ? frame - (e.shiftKey ? 10 : 1)
            : e.key === 'ArrowRight'
              ? frame + (e.shiftKey ? 10 : 1)
              : e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? last
                  : null;
        if (seek !== null) {
          e.preventDefault();
          handleSeekFrame(Math.max(0, Math.min(last, seek)));
          return;
        }
        if (e.key === ' ' && !e.shiftKey) {
          e.preventDefault();
          handleTogglePlay();
          return;
        }
        if (e.key.toLowerCase() === 'n') {
          const {annotations: all, selectedIds: sel} = useAnnotationEditor.getState();
          const id = sel.length === 1 ? sel[0] : null;
          const shown = id
            ? annotationsAtFrame(all, frame).find(a => a.id === id)
            : null;
          const source = shown ?? (id ? all.find(a => a.id === id) : null);
          if (
            id &&
            source &&
            !source.isLocked &&
            source.geometryType !== 'classification'
          ) {
            e.preventDefault();
            if (e.shiftKey) {
              if (source.frameIndex === frame && source.trackId && !isVirtualId(id)) {
                handleRemoveKeyframe(id);
              }
            } else if (isVirtualId(id) || source.frameIndex !== frame) {
              handleAddKeyframe(id);
            }
          }
          return;
        }
      }
      if (isMeta && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        // Point-cloud segmentation keeps its own paint history in the canvas;
        // consume the shortcut there first, falling back to the shape history
        // (zundo) once that stack is empty.
        const pcHandle = pointCloudCanvasRef.current;
        if (e.shiftKey) {
          if (pcHandle?.redoSegmentation()) return;
          temporalState.redo();
        } else {
          if (pcHandle?.undoSegmentation()) return;
          temporalState.undo();
        }
        return;
      }
      if (isMeta && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave();
        return;
      }
      if (isMeta && e.key.toLowerCase() === 'c') {
        if (selectedIds.length > 0) {
          e.preventDefault();
          copySelection();
        }
        return;
      }
      if (isMeta && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelection(frameAnnotations.map(a => a.id));
        return;
      }
      if (isMeta && e.key.toLowerCase() === 'd') {
        // PowerPoint-style duplicate in place. A cloud's units are metres, so a
        // nudge would throw the copy far off; it lands in place (gizmo-movable).
        if (selectedIds.length > 0) {
          e.preventDefault();
          duplicateSelection();
        }
        return;
      }
      if (isMeta && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        // Ctrl/Cmd+Shift+V clones every object from the previous sample
        // (replaces the old Alt+J); plain Ctrl/Cmd+V pastes the clipboard.
        if (e.shiftKey) void handleCloneFromPrevious();
        else pasteClipboard();
        return;
      }
      if (e.shiftKey && (e.key === '+' || e.key === '=')) {
        e.preventDefault();
        setObjectOpacity(Math.min(1, objectOpacity + 0.1));
        return;
      }
      if (e.shiftKey && (e.key === '-' || e.key === '_')) {
        e.preventDefault();
        setObjectOpacity(Math.max(0, objectOpacity - 0.1));
        return;
      }
      if (e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setShowLabels(!showLabels);
        return;
      }
      // Ground grid toggle on Shift+G.
      if (e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        setShowGrid(!showGrid);
        return;
      }
      // Comment visibility toggle on Shift+C — plain C selects the comment tool.
      if (toolFeatures.issues && e.shiftKey && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        setShowComments(!showComments);
        return;
      }
      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      // Tab cycles the selection through the object list (Shift+Tab backwards).
      if (e.key === 'Tab' && frameAnnotations.length > 0) {
        e.preventDefault();
        const ids = frameAnnotations.map(a => a.id);
        const cur = selectedIds.length
          ? ids.indexOf(selectedIds[selectedIds.length - 1])
          : -1;
        const next = e.shiftKey
          ? cur <= 0
            ? ids.length - 1
            : cur - 1
          : cur === -1 || cur === ids.length - 1
            ? 0
            : cur + 1;
        setSelection([ids[next]]);
        return;
      }
      // Cuboid gizmo transform-mode hotkeys: T translate, R rotate, S scale.
      if ((e.key === 't' || e.key === 'T') && !e.shiftKey) {
        e.preventDefault();
        setCuboidTransformMode('translate');
        return;
      }
      if ((e.key === 'r' || e.key === 'R') && !e.shiftKey) {
        e.preventDefault();
        setCuboidTransformMode('rotate');
        return;
      }
      if ((e.key === 's' || e.key === 'S') && !e.shiftKey) {
        e.preventDefault();
        setCuboidTransformMode('scale');
        return;
      }
      // F fits the selected cuboid to its points; Shift+F snaps it to ground.
      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        if (e.shiftKey) {
          pointCloudCanvasRef.current?.snapSelectedCuboidToGround();
        } else {
          pointCloudCanvasRef.current?.fitSelectedCuboidToPoints();
        }
        return;
      }
      // Shift+P paints the points inside the selected cuboid as an instance
      // (plain P is the polygon-3d tool).
      if ((e.key === 'p' || e.key === 'P') && e.shiftKey && !isMeta && !e.altKey) {
        e.preventDefault();
        handlePaintCuboidPointsRef.current();
        return;
      }
      // Numpad camera presets (CloudCompare-style; digits stay free for
      // class hotkeys): 7 Top, 1 Front, 3 Side, Shift = opposite, 5 = fit.
      if (
        e.code === 'Numpad7' ||
        e.code === 'Numpad1' ||
        e.code === 'Numpad3' ||
        e.code === 'Numpad5'
      ) {
        e.preventDefault();
        if (e.code === 'Numpad5') {
          pointCloudCanvasRef.current?.fitToView();
        } else {
          pointCloudCanvasRef.current?.setCameraPreset(
            e.code === 'Numpad7' ? 'top' : e.code === 'Numpad1' ? 'front' : 'side',
            e.shiftKey
          );
        }
        return;
      }
      // Tool selection is data-driven from the single source of truth
      // (TOOL_DEFS in constants/tools), so a letter can never pick a tool
      // this editor's toolbar doesn't offer.
      // Modified letters never select tools — Shift+G/L/C are the view
      // toggles handled above.
      const toolForKey =
        !isMeta && !e.altKey && !e.shiftKey && /^[a-z]$/i.test(e.key)
          ? toolForShortcut(e.key, toolFeatures)
          : undefined;
      if (toolForKey) {
        e.preventDefault();
        // Pressing D while the dimension tool is already active cycles the kind
        // it will place next, the way repeated tool keys work in CAD apps.
        if (toolForKey === 'dimension' && activeTool === 'dimension') {
          setDimensionKind(prev =>
            prev === 'aligned' ? 'axis' : prev === 'axis' ? 'angle' : 'aligned'
          );
        } else if (toolForKey === 'guide' && activeTool === 'guide') {
          // Pressing U again cycles axis-X → axis-Y → axis-Z → free segment.
          setGuideMode(
            prev =>
              GUIDE_MODE_ORDER[
                (GUIDE_MODE_ORDER.indexOf(prev) + 1) % GUIDE_MODE_ORDER.length
              ]
          );
        } else {
          handleToolChange(toolForKey);
        }
      } else if (e.key === 'PageUp') handleGoPrevious();
      else if (e.key === 'PageDown') handleGoNext();
      else if (e.key === 'Escape') {
        // Esc peels back one layer at a time: cancel an in-progress shape, then
        // clear the selection — objects first, then a selected (or pinned-new)
        // segmentation instance, then a selected dimension or guide — then
        // (with nothing left) fall back to the select tool so a second Esc on
        // an idle canvas re-arms selecting.
        // A half-built 3D shape or dimension/guide placement lives in the
        // canvas, so it gets asked first.
        if (pointCloudCanvasRef.current?.cancelPendingShape()) {
          // Consumed: the pending placement was the top layer.
        } else if (selectedIds.length > 0) clearSelection();
        else if (selectedSegInstances.length > 0 || activeSegInstance !== 0) {
          handleClearSegInstanceSelection();
        } else if (selectedDimensionId) selectDimension(null);
        else if (selectedGuideId) selectGuide(null);
        else if (activeTool !== 'select') setTool('select');
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedIds.length > 0) {
          deleteReal(selectedIds);
        }
      } else if (e.key >= '0' && e.key <= '9') {
        // Select the class whose configured digit hotkey matches the key —
        // not the Nth class in sort order.
        const cls = classes.find(c => c.hotkey === e.key);
        if (cls) {
          if (cls.geometry_type === 'classification') {
            toggleSampleLabel(cls.id);
          } else {
            setActiveClass(cls.id);
            const geom = drawToolsForGeometry(cls.geometry_type);
            if (geom && !geom.includes(activeTool)) {
              setTool(geom[0]);
            }
          }
        }
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    temporalState,
    setTool,
    handleToolChange,
    handleGoPrevious,
    handleGoNext,
    clearSelection,
    selectedIds,
    selectedSegInstances,
    activeSegInstance,
    handleClearSegInstanceSelection,
    selectedDimensionId,
    selectDimension,
    selectedGuideId,
    selectGuide,
    deleteAnnotations,
    setSelection,
    duplicateSelection,
    classes,
    setActiveClass,
    toggleSampleLabel,
    handleSave,
    copySelection,
    pasteClipboard,
    handleCloneFromPrevious,
    setObjectOpacity,
    objectOpacity,
    setShowLabels,
    showLabels,
    setShowComments,
    showComments,
    toolFeatures,
    frameAnnotations,
    deleteReal,
    handleAddKeyframe,
    handleRemoveKeyframe,
    activeTool,
    setShowGrid,
    showGrid,
    setCuboidTransformMode,
    isSequence,
    handleSeekFrame,
    handleTogglePlay,
  ]);

  // Fit, zoom in/out and the status bar's zoom picker move the 3D camera.
  const handleFitToScreen = useCallback(() => {
    pointCloudCanvasRef.current?.fitToView();
  }, []);

  const handleZoomIn = useCallback(() => {
    pointCloudCanvasRef.current?.zoomBy(1.2);
  }, []);

  const handleZoomOut = useCallback(() => {
    pointCloudCanvasRef.current?.zoomBy(1 / 1.2);
  }, []);

  const handleScaleChange = useCallback((scale: number) => {
    pointCloudCanvasRef.current?.setZoomPct(scale * 100);
  }, []);

  // Import a per-point label file onto the loaded cloud as point_segmentation.
  // Label import runs in two steps: parse + histogram, then an explicit
  // value→class mapping dialog (order-independent), then the actual apply.
  const openLabelMapping = useCallback(
    (labels: Int32Array) => {
      if (pointCloudInfo && labels.length !== pointCloudInfo.pointCount) {
        setLabelImportMsg(
          t('annotate.labelImport.mismatch', {
            file: labels.length,
            cloud: pointCloudInfo.pointCount,
          })
        );
        return;
      }
      const values = histogramLabels(labels);
      if (values.length > LABEL_FIELD_MAX_DISTINCT) {
        setLabelImportMsg(
          t('annotate.labelImport.tooManyValues', {found: values.length})
        );
        return;
      }
      // Remembered mapping for this dataset pre-fills the dialog.
      let defaultMapping: Record<number, string | null> | undefined;
      if (sample?.dataset_id) {
        try {
          const raw = JSON.parse(
            window.localStorage.getItem(
              `cvp.annotate.labelMapping.${sample.dataset_id}`
            ) ?? ''
          );
          if (raw && typeof raw === 'object') {
            defaultMapping = raw as Record<number, string | null>;
          }
        } catch {
          // no remembered mapping
        }
      }
      setLabelImportPending({labels, values, defaultMapping});
    },
    [t, pointCloudInfo, sample?.dataset_id]
  );

  const handleImportLabels = useCallback(
    async (file: File) => {
      try {
        openLabelMapping(parsePointLabels(await file.arrayBuffer(), file.name));
      } catch (err) {
        setLabelImportMsg(errorText(err));
      }
    },
    [openLabelMapping, errorText]
  );

  // LAS classification codes carried by the sample itself.
  const handleImportClassification = useCallback(() => {
    const classification = pointCloudCanvasRef.current?.getCloudClassification();
    if (classification) {
      openLabelMapping(classification);
    }
  }, [openLabelMapping]);

  // Auto-segmentation: run in the canvas, switch to the label color view so
  // the painted clusters are visible, and surface the outcome in the same
  // overlay message the label import uses.
  const handleRunAutoSegment = useCallback(
    async (params: AutoSegmentRunParams) => {
      const res = (await pointCloudCanvasRef.current?.runAutoSegment(params)) ?? null;
      if (res) {
        setPointCloudColorMode('label');
        setAutoSegHasHidden(res.hiddenCount > 0);
        setLabelImportMsg(
          t('annotate.autoseg.summary', {
            clusters: res.clusterCount,
            points: res.clusterPoints.toLocaleString(),
            plane: res.planeCount.toLocaleString(),
            invalid: res.invalidCount.toLocaleString(),
            noise: res.noiseCount.toLocaleString(),
          })
        );
      }
      return res;
    },
    [t]
  );

  const handleClearAutoHidden = useCallback(() => {
    pointCloudCanvasRef.current?.clearAutoHidden();
    setAutoSegHasHidden(false);
  }, []);

  // ---- Projective texture registration -------------------------------------
  // The saved registration lives in metadata.texture; while the panel is open
  // the working (draft) correspondences drive a live preview instead.
  const savedRegistration = textureMeta?.registration ?? null;
  const draftRegistration = useMemo<TextureRegistration | null>(() => {
    if (!textureBitmap) return null;
    return {
      imageWidth: textureBitmap.width,
      imageHeight: textureBitmap.height,
      points: uvRegPoints,
    };
  }, [textureBitmap, uvRegPoints]);
  // What the canvas actually renders: the draft while editing, else the saved.
  const effectiveRegistration = uvRegOpen ? draftRegistration : savedRegistration;
  // Live reprojection error for the panel (px), null until solvable.
  const uvRegError = useMemo<number | null>(() => {
    if (!isRegistrationSolvable(draftRegistration)) return null;
    const camera = solveCameraMatrix(
      draftRegistration.points.map(p => p.world),
      draftRegistration.points.map(p => p.px)
    );
    return camera
      ? reprojectionError(
          draftRegistration.points.map(p => p.world),
          draftRegistration.points.map(p => p.px),
          camera
        )
      : null;
  }, [draftRegistration]);

  // Registration correspondences drawn on the cloud, color-matched to the
  // panel's pixel markers; the point awaiting its pixel is the pending one.
  const uvRegWorldMarkers = useMemo<WorldMarker[]>(() => {
    if (!uvRegOpen) return [];
    const markers: WorldMarker[] = uvRegPoints.map((p, i) => ({
      position: p.world,
      color: markerColor(i),
    }));
    if (uvRegPendingWorld) {
      markers.push({
        position: uvRegPendingWorld,
        color: markerColor(uvRegPoints.length),
        pending: true,
      });
    }
    return markers;
  }, [uvRegOpen, uvRegPoints, uvRegPendingWorld]);

  // The texture color view needs a decoded texture plus UVs (native or
  // registered). Fall back to RGB when neither is available — but not while
  // registering, where the preview is expected before enough pairs exist.
  const hasUsableUv =
    !!pointCloudInfo?.hasUv || isRegistrationSolvable(effectiveRegistration);
  useEffect(() => {
    if (
      pointCloudColorMode === 'texture' &&
      !uvRegOpen &&
      !(textureBitmap && hasUsableUv)
    ) {
      setPointCloudColorMode('rgb');
    }
  }, [pointCloudColorMode, textureBitmap, hasUsableUv, uvRegOpen]);

  const handleOpenUvReg = useCallback(() => {
    setUvRegPoints(savedRegistration?.points ?? []);
    setUvRegPendingWorld(null);
    setUvRegPendingPx(null);
    setUvRegOpen(true);
    setPointCloudColorMode('texture');
  }, [savedRegistration]);

  const handleCloseUvReg = useCallback(() => {
    setUvRegOpen(false);
    setUvRegPendingWorld(null);
    setUvRegPendingPx(null);
  }, []);

  // Read the pending pair through refs so the pick handlers can decide without
  // nesting setState calls inside an updater — an impure updater would be
  // double-invoked under StrictMode and record the pair twice.
  const uvRegPendingWorldRef = useRef(uvRegPendingWorld);
  const uvRegPendingPxRef = useRef(uvRegPendingPx);
  uvRegPendingWorldRef.current = uvRegPendingWorld;
  uvRegPendingPxRef.current = uvRegPendingPx;

  // A 3D point picked in the canvas; commit a pair once a pixel is also set.
  const handlePickWorldPoint = useCallback((world: [number, number, number]) => {
    const px = uvRegPendingPxRef.current;
    if (px) {
      setUvRegPoints(prev => [...prev, {world, px}]);
      setUvRegPendingPx(null);
    } else {
      setUvRegPendingWorld(world);
    }
  }, []);

  // A pixel picked in the image; commit a pair once a 3D point is also set.
  const handlePickPixel = useCallback((px: [number, number]) => {
    const world = uvRegPendingWorldRef.current;
    if (world) {
      setUvRegPoints(prev => [...prev, {world, px}]);
      setUvRegPendingWorld(null);
    } else {
      setUvRegPendingPx(px);
    }
  }, []);

  const handleRemoveUvRegPoint = useCallback((index: number) => {
    setUvRegPoints(prev => prev.filter((_, i) => i !== index));
  }, []);

  const handleResetUvReg = useCallback(() => {
    setUvRegPoints([]);
    setUvRegPendingWorld(null);
    setUvRegPendingPx(null);
  }, []);

  const handleSaveUvReg = useCallback(async () => {
    if (!sample || !isRegistrationSolvable(draftRegistration)) return;
    setUvRegSaving(true);
    try {
      await updateSampleMutation.mutateAsync({
        metadata: metadataWithRegistration(sample.metadata, draftRegistration),
      });
      handleCloseUvReg();
    } catch (err) {
      setTextureError(errorText(err));
    } finally {
      setUvRegSaving(false);
    }
  }, [sample, draftRegistration, updateSampleMutation, handleCloseUvReg, errorText]);

  const handleConfirmLabelMapping = useCallback(
    (mapping: Array<[number, string | null]>) => {
      const pending = labelImportPending;
      setLabelImportPending(null);
      if (!pending) return;
      const res = pointCloudCanvasRef.current?.importPointLabels(
        pending.labels,
        mapping
      );
      if (!res || res.status === 'no-cloud') {
        setLabelImportMsg(t('annotate.labelImport.noCloud'));
      } else if (res.status === 'count-mismatch') {
        setLabelImportMsg(
          t('annotate.labelImport.mismatch', {
            file: res.fileCount ?? 0,
            cloud: res.total,
          })
        );
      } else {
        setLabelImportMsg(t('annotate.labelImport.ok', {applied: res.applied}));
        setPointCloudColorMode('label');
        if (sample?.dataset_id) {
          window.localStorage.setItem(
            `cvp.annotate.labelMapping.${sample.dataset_id}`,
            JSON.stringify(Object.fromEntries(mapping))
          );
        }
      }
    },
    [labelImportPending, t, sample?.dataset_id]
  );

  // Stable handlers — defined before any early return so hook order is fixed.
  // Keeping these referentially stable lets the memoized canvas/panels bail out
  // of re-rendering during the high-frequency drawing/cursor updates.
  const handleSelectFromStage = useCallback(
    (id: string | null, mode: SelectMode) => {
      // Any canvas selection (object or empty-area deselect) also clears a
      // selected comment pin and the highlighted point-cloud instance: object
      // selection and seg-instance selection are mutually exclusive.
      setSelectedIssueId(null);
      setActiveSegInstance(0);
      if (id === null) clearSelection();
      else {
        selectAnnotation(id, mode);
        // Objects are picked on the canvas, not from a list, so surface their
        // properties immediately — they live in the Objects tab.
        setSidebarTab('objects');
      }
    },
    [clearSelection, selectAnnotation]
  );
  const handleAddCuboid = useCallback(
    (geometry: CuboidGeometry, classId: string) =>
      addAnnotation({classId, geometryType: 'cuboid', geometry}),
    [addAnnotation]
  );
  // 시퀀스의 가상 객체를 고치면 그 프레임의 키프레임이 된다(`commitTrackedEdit`).
  const handleUpdateCuboid = useCallback(
    (id: string, geometry: CuboidGeometry) => commitTrackedEdit(id, geometry),
    [commitTrackedEdit]
  );
  const handleUpdateVector3D = useCallback(
    (id: string, geometry: Vector3DGeometry) => commitTrackedEdit(id, geometry),
    [commitTrackedEdit]
  );
  const handleApplyCuboidDefaultSize = useCallback(
    (classId: string, dimensions: [number, number, number]) => {
      const ok = pointCloudCanvasRef.current?.setDefaultCuboidSize(classId, dimensions);
      if (ok) toast.success(t('annotate.properties.defaultSizeApplied'));
    },
    [t]
  );
  const handleAddPoint3D = useCallback(
    (geometry: Point3DGeometry, classId: string) =>
      addAnnotation({classId, geometryType: 'point_3d', geometry}),
    [addAnnotation]
  );
  const handleAddPolyline3D = useCallback(
    (geometry: Polyline3DGeometry, classId: string) =>
      addAnnotation({classId, geometryType: 'polyline_3d', geometry}),
    [addAnnotation]
  );
  const handleAddPolygon3D = useCallback(
    (geometry: Polygon3DGeometry, classId: string) =>
      addAnnotation({classId, geometryType: 'polygon_3d', geometry}),
    [addAnnotation]
  );
  const handleAddKeypoints3D = useCallback(
    (geometry: Keypoints3DGeometry, classId: string) =>
      addAnnotation({classId, geometryType: 'keypoints_3d', geometry}),
    [addAnnotation]
  );
  // Picking a class auto-selects a matching draw tool (even from select/pan) so
  // choosing a class immediately arms the right tool for its geometry. Kept as-is
  // when the current tool can already draw that geometry.
  const handleActiveClassChange = useCallback(
    (classId: string) => {
      const geometryType = classes.find(c => c.id === classId)?.geometry_type;
      // Classification classes label the sample; the active class and tool stay
      // put so an in-progress drawing flow isn't disturbed.
      if (geometryType === 'classification') {
        toggleSampleLabel(classId);
        return;
      }
      setActiveClass(classId);
      const geom = drawToolsForGeometry(geometryType);
      if (geom && !geom.includes(activeTool)) {
        setTool(geom[0]);
      }
    },
    [setActiveClass, classes, activeTool, setTool, toggleSampleLabel]
  );

  // Classes each drawing tool can paint with, for the toolbar's right-click
  // class menu. Tools without a geometry (select/pan/comment/dimension/guide)
  // and tools with no compatible class get no menu.
  const toolClassOptions = useMemo(() => {
    const map: Partial<Record<EditorTool, ToolClassOption[]>> = {};
    for (const {tool} of toolDefsFor(toolFeatures)) {
      const geom =
        tool === 'segment-lasso' || tool === 'segment-rect'
          ? 'point_segmentation'
          : toolGeometry(tool);
      if (!geom) {
        continue;
      }
      const compatible = classes.filter(c => classMatchesGeometry(c, geom));
      if (compatible.length === 0) {
        continue;
      }
      map[tool] = compatible.map(c => ({
        id: c.id,
        name: c.name,
        color: c.color,
        hotkey: c.hotkey,
      }));
    }
    return map;
  }, [classes, toolFeatures]);

  // Right-click class pick on a tool button: arm that class and switch to the
  // tool in one gesture. Mirrors handleToolChange's segmentation side effects.
  const handleToolClassSelect = useCallback(
    (tool: EditorTool, classId: string) => {
      if (tool === 'segment-lasso' || tool === 'segment-rect') {
        if (pointCloudOctreeSource) {
          return;
        }
        setPointCloudColorMode('label');
      }
      setActiveClass(classId);
      setTool(tool);
    },
    [pointCloudOctreeSource, setPointCloudColorMode, setActiveClass, setTool]
  );

  // Geometry tools with no class for their shape — rendered dimmed; clicking one
  // opens the quick add-class flow above.
  const unconfiguredTools = useMemo<EditorTool[]>(() => {
    return toolDefsFor(toolFeatures)
      .map(def => def.tool)
      .filter(tool => {
        // Segmentation tools paint with point_segmentation classes.
        const geom =
          tool === 'segment-lasso' || tool === 'segment-rect'
            ? 'point_segmentation'
            : toolGeometry(tool);
        return geom !== null && !classes.some(c => classMatchesGeometry(c, geom));
      });
  }, [classes, toolFeatures]);

  const handleQuickClassSubmit = useCallback(async () => {
    const datasetId = sample?.dataset_id;
    if (!datasetId || !quickClassForm.name.trim()) return;
    const isKeypoint = quickClassForm.geometryType === 'keypoints_3d';
    const preset = isKeypoint
      ? (keypointPresets ?? []).find(p => p.id === quickClassForm.keypointPresetId)
      : undefined;
    const created = await createClassMutation.mutateAsync({
      datasetId,
      name: quickClassForm.name.trim(),
      color: quickClassForm.color,
      geometryType: quickClassForm.geometryType,
      hotkey: quickClassForm.hotkey.trim() || null,
      ...(preset ? {settings: skeletonSettingsFromPreset(preset)} : {}),
    });
    // Success: keep the tool that triggered the dialog and make the new class
    // active. Programmatic close does not fire onOpenChange, so no revert runs.
    const tool = pendingClassTool;
    setPendingClassTool(null);
    setClassDialogOpen(false);
    if (created) setActiveClass(created.id);
    if (tool) setTool(tool);
    // Segmentation tools need label colors visible to see the paint.
    if (tool === 'segment-lasso' || tool === 'segment-rect') {
      setPointCloudColorMode('label');
    }
  }, [
    sample?.dataset_id,
    quickClassForm,
    keypointPresets,
    createClassMutation,
    pendingClassTool,
    setActiveClass,
    setTool,
    setPointCloudColorMode,
  ]);

  const handleClassDialogOpenChange = useCallback(
    (open: boolean) => {
      setClassDialogOpen(open);
      // User dismissed (Esc/overlay/Cancel) without creating — restore the tool.
      if (!open && pendingClassTool) {
        setTool(previousTool);
        setPendingClassTool(null);
      }
    },
    [pendingClassTool, previousTool, setTool]
  );

  const handleToggleGrid = useCallback(
    () => setShowGrid(!showGrid),
    [setShowGrid, showGrid]
  );
  const handleUndo = useCallback(
    () => useAnnotationEditor.temporal.getState().undo(),
    []
  );
  const handleRedo = useCallback(
    () => useAnnotationEditor.temporal.getState().redo(),
    []
  );
  const handleSampleTagAdd = useCallback(
    (tagMetaId: string, value: string | null) => {
      if (!sampleId) return;
      void upsertSampleTagMutation.mutateAsync({sampleId, tagMetaId, value});
    },
    [sampleId, upsertSampleTagMutation]
  );
  const handleSampleTagRemove = useCallback(
    (id: string) => {
      void removeSampleTagMutation.mutateAsync(id);
    },
    [removeSampleTagMutation]
  );
  const handleSampleTagValue = useCallback(
    (id: string, value: string | null) => {
      const existing = sampleTags.find(tg => tg.id === id);
      if (!existing || !sampleId) return;
      void upsertSampleTagMutation.mutateAsync({
        sampleId,
        tagMetaId: existing.tag_meta_id,
        value,
        frameIndex: existing.frame_index,
        frameEnd: existing.frame_end,
      });
    },
    [sampleId, sampleTags, upsertSampleTagMutation]
  );
  const handleSampleTagRange = useCallback(
    (id: string, frameIndex: number | null, frameEnd: number | null) => {
      const existing = sampleTags.find(tg => tg.id === id);
      if (!existing || !sampleId) return;
      void upsertSampleTagMutation.mutateAsync({
        sampleId,
        tagMetaId: existing.tag_meta_id,
        value: existing.value,
        frameIndex,
        frameEnd,
      });
    },
    [sampleId, sampleTags, upsertSampleTagMutation]
  );
  // 오브젝트 행의 접이식(chevron) 영역에 들어가는 인라인 속성 에디터. 어느 행이든
  // 펼칠 수 있도록 선택 상태가 아니라 행의 어노테이션을 직접 받는다. 기본 크기
  // 저장(onApplyCuboidDefaultSize)은 cuboid 지오메트리에서만 그려지고 cuboid는
  // 포인트 클라우드 전용이므로 샘플 타입 게이트 없이 넘겨도 안전하다.
  const renderObjectProperties = useCallback(
    (ann: EditorAnnotation) => (
      <ObjectProperties
        annotation={ann}
        classes={classes}
        onChangeClass={(id, classId) => updateAnnotation(id, {classId})}
        onUpdateCuboid={handleUpdateCuboid}
        onUpdateVector3D={handleUpdateVector3D}
        onApplyCuboidDefaultSize={handleApplyCuboidDefaultSize}
        sequence={
          isSequence
            ? {
                annotations,
                currentFrame,
                onAddKeyframe: handleAddKeyframe,
                onRemoveKeyframe: handleRemoveKeyframe,
                onAssignTrack: handleAssignTrack,
                onDetachTrack: handleDetachTrack,
              }
            : undefined
        }
        tagsSection={
          features.tags ? (
            <AnnotationObjectTags
              serverAnnotationId={ann.serverId ?? null}
              tagMetas={tagMetas}
            />
          ) : undefined
        }
      />
    ),
    [
      features.tags,
      classes,
      updateAnnotation,
      handleUpdateCuboid,
      handleUpdateVector3D,
      handleApplyCuboidDefaultSize,
      tagMetas,
      isSequence,
      annotations,
      currentFrame,
      handleAddKeyframe,
      handleRemoveKeyframe,
      handleAssignTrack,
      handleDetachTrack,
    ]
  );

  const sampleAppliedTags = useMemo(
    () =>
      sampleTags.map(tg => ({
        id: tg.id,
        tag_meta_id: tg.tag_meta_id,
        value: tg.value,
        frame_index: tg.frame_index,
        frame_end: tg.frame_end,
      })),
    [sampleTags]
  );

  // 앱이 샘플을 불러오고 데이터셋 · 종류를 맞춘 뒤에 그린다(불러오는 중 · 없는 샘플 · 주소 바로잡기 ·
  // 지원하지 않는 종류 안내는 앱의 route 가 한다). 포인트 클라우드가 아니면 아무것도 그리지 않는다.
  if (
    !sample ||
    sample.dataset_id !== datasetId ||
    sample.sample_type !== 'point_cloud'
  ) {
    return null;
  }

  const saveStatus =
    saveState === 'saving'
      ? t('annotate.status.saving')
      : hasUnsaved
        ? t('annotate.status.pending')
        : lastSavedAt
          ? t('annotate.status.saved', {time: formatTime(lastSavedAt)})
          : undefined;

  // ---- Point cloud editor chrome -------------------------------------------
  // Actions live in the header; display settings in the header popover; the
  // remaining controls render through PointCloudCanvas overlay slots anchored
  // to the main 3D view — so nothing covers the docked ortho split views.
  // Capture the current 3D view and store it as the sample thumbnail. Gives a
  // sharper, hand-framed thumbnail than the Worker's automatic BEV render.
  const handleCaptureSnapshot = async () => {
    const handle = pointCloudCanvasRef.current;
    if (!handle) return;
    setIsCapturingSnapshot(true);
    try {
      const blob = await handle.captureSnapshot();
      if (!blob) {
        toast.error(t('annotate.snapshot.failed'));
        return;
      }
      await uploadThumbnailMutation.mutateAsync({
        datasetId: sample.dataset_id,
        sampleId: sample.id,
        blob,
      });
      toast.success(t('annotate.snapshot.saved'));
    } catch {
      toast.error(t('annotate.snapshot.failed'));
    } finally {
      setIsCapturingSnapshot(false);
    }
  };
  // Drop the stored thumbnail. The cloud file is untouched, so the Worker
  // renders its automatic BEV thumbnail again on the next request.
  const handleDeleteThumbnail = async () => {
    try {
      await deleteThumbnailMutation.mutateAsync({
        datasetId: sample.dataset_id,
        sampleId: sample.id,
      });
      toast.success(t('annotate.snapshot.removed'));
    } catch {
      toast.error(t('annotate.snapshot.removeFailed'));
    }
  };
  // Post-hoc 3D optimization: build the CVPO octree from the already-loaded
  // original buffer (no re-download) and upload it as the sample's derivative.
  // Offered only when the sample has no octree yet and the full cloud is open.
  const octreeMeta = sampleOctreeMeta(sample.metadata);
  const hasOctree = !!octreeMeta;
  const canBuildOctree = !hasOctree && !!pointCloudBuffer;
  // Which load path the open cloud is actually on (streaming = view-only).
  const isStreamingOpen = !!pointCloudOctreeSource;
  const handleSwitchToFullLoad = () => {
    setFullLoadSampleId(sample.id);
  };
  const handleSwitchToStreaming = () => {
    // Switching remounts the cloud and drops in-memory edits — save first.
    if (isDirty) {
      toast.warning(t('annotate.octreeInfo.saveBeforeSwitch'));
      return;
    }
    setFullLoadSampleId(prev => (prev === sample.id ? null : prev));
  };
  const handleBuildOctree = async () => {
    if (!pointCloudBuffer || octreeBuildPercent !== null) return;
    const controller = new AbortController();
    octreeAbortRef.current = controller;
    setOctreeBuildPercent(0);
    // The finished octree flips shouldStreamOctree() to true, which would
    // reload the open sample in streaming mode mid-session — pin the current
    // full-load view first (harmless leftover if the build fails).
    setFullLoadSampleId(sample.id);
    // Same stage → percent mapping as the upload dialog's octree progress.
    const stageBase: Record<string, [number, number]> = {
      read: [0, 40],
      build: [40, 60],
      encode: [60, 80],
      upload: [80, 100],
    };
    try {
      await uploadOctreeMutation.mutateAsync({
        datasetId: sample.dataset_id,
        sampleId: sample.id,
        file: new Blob([pointCloudBuffer]),
        fileName: sample.name,
        signal: controller.signal,
        onProgress: (stage, fraction) => {
          // Worker callbacks can trail the abort — don't reopen the dialog.
          if (controller.signal.aborted) return;
          const [from, to] = stageBase[stage] ?? [0, 100];
          setOctreeBuildPercent(Math.round(from + (to - from) * Math.min(1, fraction)));
        },
      });
      toast.success(t('annotate.octree.saved'));
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        toast.info(t('annotate.octree.canceled'));
      } else {
        toast.error(
          t('annotate.octree.failed', {
            reason: errorText(err),
          })
        );
      }
    } finally {
      octreeAbortRef.current = null;
      setOctreeBuildPercent(null);
    }
  };
  const handleCancelOctree = () => {
    octreeAbortRef.current?.abort();
  };
  const handleDeleteOctree = async () => {
    // Losing the octree remounts the cloud on the full-download path, which
    // drops in-memory edits — same guard as the load-mode switch.
    if (isDirty) {
      toast.warning(t('annotate.octree.saveBeforeDelete'));
      return;
    }
    try {
      await deleteOctreeMutation.mutateAsync({
        datasetId: sample.dataset_id,
        sampleId: sample.id,
      });
      // The full-load pin only exists to override streaming; without an octree
      // it would keep a stale override around.
      setFullLoadSampleId(prev => (prev === sample.id ? null : prev));
      toast.success(t('annotate.octree.removed'));
    } catch (err) {
      toast.error(
        t('annotate.octree.removeFailed', {
          reason: errorText(err),
        })
      );
    }
  };
  const pcHeaderActions = (
    <>
      <input
        ref={labelInputRef}
        type="file"
        accept=".label,.labels,.npy,.txt,.csv"
        className="hidden"
        onChange={e => {
          const f = e.target.files?.[0];
          if (f) void handleImportLabels(f);
          e.target.value = '';
        }}
      />
      {/* 썸네일 캡처와 옥트리 정보/생성은 사이드바 "샘플" 탭의 서브탭에 있다. */}
      <Hint label={t('annotate.labelImport.button')}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          aria-label={t('annotate.labelImport.button')}
          onClick={() => labelInputRef.current?.click()}
        >
          <FileUp className="h-4 w-4" />
        </Button>
      </Hint>
      {pointCloudInfo?.hasClassification && (
        <Hint label={t('annotate.labelImport.fromClassification')}>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            aria-label={t('annotate.labelImport.fromClassification')}
            onClick={handleImportClassification}
          >
            <Boxes className="h-4 w-4" />
          </Button>
        </Hint>
      )}
      <Hint label={t('annotate.autoseg.button')}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          aria-label={t('annotate.autoseg.button')}
          onClick={() => setAutoSegOpen(true)}
        >
          <Wand2 className="h-4 w-4" />
        </Button>
      </Hint>
    </>
  );
  const pcDisplayControls = {
    upAxis: sceneUpAxis,
    onUpAxisChange: handleUpAxisChange,
    segVisibilityMode,
    onSegVisibilityModeChange: setSegVisibilityMode,
    sliceRange,
    onSliceRangeChange: setSliceRange,
    showOrthoViews,
    onShowOrthoViewsChange: handleShowOrthoViewsChange,
    continuousRotation,
    onContinuousRotationChange: handleContinuousRotationChange,
    orbitPivotMode,
    onOrbitPivotModeChange: handleOrbitPivotModeChange,
  };
  // Current variant for tools whose shortcut cycles one (guide mode via U,
  // dimension kind via D) — shown in the bottom-left hints card so the active
  // mode is visible, and clickable to switch without cycling.
  const toolVariant =
    activeTool === 'guide'
      ? {
          label: t('annotate.guide.mode.label'),
          value: guideMode,
          options: [
            {value: 'axis-x', label: 'X'},
            {value: 'axis-y', label: 'Y'},
            {value: 'axis-z', label: 'Z'},
            {value: 'segment', label: t('annotate.guide.mode.segment')},
          ],
          onChange: (v: string) => setGuideMode(v as GuideMode),
        }
      : activeTool === 'dimension'
        ? {
            label: t('annotate.dimension.kindLabel'),
            value: dimensionKind,
            options: [
              {value: 'aligned', label: t('annotate.dimension.kind.aligned')},
              {value: 'axis', label: t('annotate.dimension.kind.axis')},
              {value: 'angle', label: t('annotate.dimension.kind.angle')},
            ],
            onChange: (v: string) => setDimensionKind(v as DimensionKind),
          }
        : undefined;
  // Placement help that tracks the active variant — axis guides take one click,
  // segment guides two. (The dimension tool states its current step instead,
  // see dimensionPlacementStatus.)
  const toolHelpOverride = activeTool === 'guide' ? guideHelp(guideKind) : undefined;
  // 치수 도구는 클릭 순서를 나열하는 대신 지금 찍어야 할 점 하나를 말한다.
  // (이 자리는 early return 아래라 훅을 쓸 수 없다 — toolVariant 처럼 직접 계산한다.)
  const dimensionPlacementStatus =
    activeTool === 'dimension'
      ? t(
          dimensionPlacementStep(
            dimensionKind,
            dimensionPlaced
          ) as 'annotate.dimension.step.point1'
        )
      : undefined;
  // Point cloud color modes for the toolbar's bottom picker (ToolSidebar).
  const pointCloudColorOptions = (
    [
      ['rgb', 'annotate.colorView.rgb', 'annotate.colorView.desc.rgb'],
      ['label', 'annotate.colorView.labels', 'annotate.colorView.desc.labels'],
      ['height', 'annotate.colorView.height', 'annotate.colorView.desc.height'],
      [
        'intensity',
        'annotate.colorView.intensity',
        'annotate.colorView.desc.intensity',
      ],
      ['texture', 'annotate.colorView.texture', 'annotate.colorView.desc.texture'],
    ] as const
  )
    .filter(([mode]) => mode !== 'intensity' || pointCloudInfo?.hasIntensity)
    // Streaming LOD has no segmentation buffers or UVs to color from.
    .filter(
      ([mode]) => !pointCloudOctreeSource || (mode !== 'label' && mode !== 'texture')
    )
    .map(([mode, key, descKey]) => {
      // Texture stays visible even without a texture, but is disabled
      // until an image is attached and UVs exist (native or registered).
      const hasUv =
        pointCloudInfo?.hasUv || isRegistrationSolvable(effectiveRegistration);
      const disabled = mode === 'texture' && !(textureBitmap && hasUv);
      return {
        mode,
        label: t(key),
        description: t(descKey),
        disabled,
        title: disabled
          ? t(
              pointCloudInfo?.hasUv
                ? 'annotate.texture.disabledNoImage'
                : 'annotate.texture.disabledNoUv'
            )
          : undefined,
      };
    });
  const pcTopLeftOverlay = labelImportMsg ? (
    <span className="rounded bg-black/60 px-2 py-1 text-xs text-white">
      {labelImportMsg}
    </span>
  ) : undefined;
  // Cuboid transform toolbar — stacked below the viewport gizmo (top-right) so
  // it no longer overlaps the gizmo's axis cube.
  const cuboidSelected = selectedIds.some(id =>
    frameAnnotations.some(a => a.id === id && a.geometryType === 'cuboid')
  );
  const pcTopRightOverlay = cuboidSelected ? (
    <div
      className="flex flex-col items-center gap-1 rounded-md border border-border/60 bg-background/80 p-1 shadow-sm backdrop-blur"
      role="group"
      aria-label={t('annotate.transformMode.label')}
    >
      {(
        [
          ['translate', Move3d],
          ['scale', Scale3d],
          ['rotate', Rotate3d],
        ] as const
      ).map(([mode, Icon]) => (
        <Hint key={mode} label={t(`annotate.transformMode.${mode}`)}>
          <button
            type="button"
            aria-label={t(`annotate.transformMode.${mode}`)}
            aria-pressed={cuboidTransformMode === mode}
            className={cn(
              'inline-flex h-7 w-7 items-center justify-center rounded transition-colors',
              cuboidTransformMode === mode
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-accent hover:text-foreground'
            )}
            onClick={() => setCuboidTransformMode(mode)}
          >
            <Icon className="h-4 w-4" />
          </button>
        </Hint>
      ))}
      {cuboidTransformMode === 'rotate' && (
        <Hint
          label={t(
            rotationAxisLock
              ? 'annotate.transformMode.axisLocked'
              : 'annotate.transformMode.axisUnlocked'
          )}
        >
          <button
            type="button"
            aria-pressed={rotationAxisLock}
            className={cn(
              'inline-flex h-7 w-7 items-center justify-center rounded transition-colors',
              rotationAxisLock
                ? 'text-muted-foreground hover:bg-accent hover:text-foreground'
                : 'bg-primary text-primary-foreground'
            )}
            onClick={() => setRotationAxisLock(v => !v)}
          >
            {rotationAxisLock ? (
              <LockKeyhole className="h-4 w-4" />
            ) : (
              <LockKeyholeOpen className="h-4 w-4" />
            )}
          </button>
        </Hint>
      )}
      <div className="my-0.5 h-px w-5 bg-border/60" />
      <Hint label={t('annotate.cuboidActions.fit')}>
        <button
          type="button"
          aria-label={t('annotate.cuboidActions.fit')}
          className="inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          onClick={() => pointCloudCanvasRef.current?.fitSelectedCuboidToPoints()}
        >
          <Shrink className="h-4 w-4" />
        </button>
      </Hint>
      <Hint label={t('annotate.cuboidActions.snap')}>
        <button
          type="button"
          aria-label={t('annotate.cuboidActions.snap')}
          className="inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          onClick={() => pointCloudCanvasRef.current?.snapSelectedCuboidToGround()}
        >
          <ArrowDownToLine className="h-4 w-4" />
        </button>
      </Hint>
      <Hint label={t('annotate.cuboidActions.paint')}>
        <button
          type="button"
          aria-label={t('annotate.cuboidActions.paint')}
          className="inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          onClick={handlePaintCuboidPoints}
        >
          <PaintBucket className="h-4 w-4" />
        </button>
      </Hint>
    </div>
  ) : undefined;

  // 오브젝트 목록은 "오브젝트"(어노테이션)와 "포인트"(세그먼트 인스턴스) 서브탭으로
  // 나뉘어 두 번 마운트된다.
  const renderObjectsPanel = (section: 'objects' | 'points') => (
    <ObjectsPanel
      section={section}
      annotations={annotations}
      classes={classes}
      selectedIds={selectedIds}
      onSelectionChange={setSelection}
      onSetLock={setLockMany}
      onSetHidden={setHiddenMany}
      onDeleteMany={deleteAnnotations}
      renderObjectProperties={renderObjectProperties}
      onReorder={reorderAnnotations}
      onRowContextMenu={handleObjectRowContextMenu}
      isSequence={isSequence}
      currentFrame={currentFrame}
      onSeekFrame={handleSeekFrame}
      onMergeTrack={isSequence ? handleMergeTrack : undefined}
      onDetachTrack={isSequence ? handleDetachTrack : undefined}
      segInstances={segInstanceRows}
      activeSegInstanceId={activeSegInstance}
      onSelectSegInstance={handleSelectSegInstance}
      onDeleteSegInstance={handleDeleteSegInstance}
      selectedSegInstanceIds={selectedSegInstances}
      onToggleSegInstanceSelected={handleToggleSegInstanceSelected}
      onMergeSegInstances={handleMergeSegInstances}
      onClearSegInstanceSelection={handleClearSegInstanceSelection}
    />
  );

  // 샘플 단위 속성(태그). "샘플" 탭의 서브탭에 들어간다.
  const tagsPanelNode = (
    <TagsPanel
      title={t('annotate.tags.sampleTitle')}
      tagMetas={tagMetas}
      appliedTags={sampleAppliedTags}
      availableScope="sample"
      onAdd={handleSampleTagAdd}
      onRemove={handleSampleTagRemove}
      onValueChange={handleSampleTagValue}
      onRangeChange={handleSampleTagRange}
      showFrameRange={isSequence}
      onCreateTagMeta={handleOpenCreateTagMeta}
      onEditTagMeta={handleOpenEditTagMeta}
    />
  );

  return (
    // 라우트 레이아웃 프레임의 fill 본문 — 남은 높이를 정확히 받는다. 샘플 이름은 프레임의
    // 제목 줄에도 있지만, 표시 모드 '전체'에서는 breadcrumb 가 숨으므로 샘플 목록으로
    // 돌아가는 단추는 편집 도구 줄(`EditorHeader`, 본문 첫 줄)이 든다.
    <>
      <div
        className="flex min-h-0 w-full flex-1 flex-col overflow-hidden border-t border-border bg-background"
        data-testid="annotate-root"
      >
        <EditorHeader
          saveState={saveState}
          canUndo={canUndo && temporalState.pastStates.length > 0}
          canRedo={temporalState.futureStates.length > 0}
          hasPrevious={hasPrevious}
          hasNext={hasNext}
          position={position}
          samples={siblingSamples}
          currentIndex={currentIndex}
          datasetId={sample?.dataset_id}
          onSelectSample={onOpenSample}
          onBack={onBack}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onSave={handleSave}
          saveDisabled={!writable}
          onZoomIn={handleZoomIn}
          onZoomOut={handleZoomOut}
          onFitToScreen={handleFitToScreen}
          onPrevious={handleGoPrevious}
          onNext={handleGoNext}
          showGrid={showGrid}
          onToggleGrid={handleToggleGrid}
          status={features.sampleStatus ? sample.status : undefined}
          onStatusChange={features.sampleStatus ? handleStatusChange : undefined}
          onShowShortcuts={() => setShortcutsOpen(true)}
          onShowRawData={handleShowRawData}
          onCloneFromPrevious={
            hasPrevious && !isSequence ? handleCloneFromPrevious : undefined
          }
          extraActions={pcHeaderActions}
          sequence={
            sequenceMeta
              ? {frameCount: sequenceMeta.frameCount, fps: sequenceMeta.fps}
              : undefined
          }
        />
        {saveError && (
          <div className="flex items-center justify-between gap-2 border-b border-destructive/30 bg-destructive/10 px-3 py-1.5 text-xs text-destructive">
            <span>
              {saveError === 'conflict'
                ? t('annotate.conflict.message')
                : saveError === 'locked'
                  ? t('datasetLock.editorSaveRejected')
                  : t('annotate.saveFailed')}
            </span>
            <button
              type="button"
              className="font-medium underline"
              onClick={() => void handleReloadAnnotations()}
            >
              {t('annotate.conflict.reload')}
            </button>
          </div>
        )}
        <EditorLockBanner reason={lockReason} />
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <ToolSidebar
            features={toolFeatures}
            activeTool={activeTool}
            onToolChange={handleToolChange}
            unconfiguredTools={unconfiguredTools}
            disabledTools={
              pointCloudOctreeSource ? STREAMING_DISABLED_TOOLS : undefined
            }
            disabledToolsReason={
              pointCloudOctreeSource ? t('annotate.tools.streamingDisabled') : undefined
            }
            activeClassId={activeClassId}
            toolClassOptions={toolClassOptions}
            onToolClassSelect={handleToolClassSelect}
            pointCloudColorMode={pointCloudColorMode}
            pointCloudColorOptions={pointCloudColorOptions}
            onPointCloudColorModeChange={setPointCloudColorMode}
          />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
              <PointCloudCanvas
                ref={pointCloudCanvasRef}
                data={pointCloudBuffer ?? undefined}
                sequenceFrame={sequenceFrames.frame}
                octreeSource={pointCloudOctreeSource}
                downloadProgress={
                  isSequence ? sequenceFrames.progress : pointCloudProgress
                }
                colorView={pointCloudColorMode}
                textureBitmap={textureBitmap}
                textureRegistration={effectiveRegistration}
                pickWorldMode={uvRegOpen}
                onPickWorldPoint={handlePickWorldPoint}
                worldMarkers={uvRegWorldMarkers}
                onCloudLoaded={handleCloudLoaded}
                onFrameMounted={isSequence ? handleFrameMounted : undefined}
                trackPath={trackPath}
                onLodShownPointsChange={setLodShownPoints}
                fileName={sample.name}
                annotations={frameAnnotations}
                classes={classes}
                selectedIds={selectedIds}
                activeTool={activeTool}
                activeClassId={activeClassId}
                transformMode={cuboidTransformMode}
                rotationAxisLock={rotationAxisLock}
                upAxis={sceneUpAxis}
                showGrid={showGrid}
                gridOpacity={gridOpacity}
                gridHeight={gridHeight}
                showOrthoViews={showOrthoViews}
                continuousRotation={continuousRotation}
                orbitPivotMode={orbitPivotMode}
                zoomLimits={zoomLimits}
                onZoomChange={setPcZoomPct}
                segVisibilityMode={segVisibilityMode}
                hiddenSegClassIds={hiddenSegClassIds}
                segSelectionScope={segSelectionScope}
                sliceRange={sliceRange}
                dimensions={showDimensions ? storeDimensions : EMPTY_DIMENSIONS}
                dimensionStyle={dimensionRenderStyle}
                guides={showGuides ? storeGuides : EMPTY_GUIDES}
                guideStyle={guideRenderStyle}
                guideKind={guideKind}
                guideAxis={guideAxis}
                selectedGuideId={selectedGuideId}
                hoveredGuideId={hoveredGuideId}
                onAddGuide={handleAddGuide}
                onSelectGuide={selectGuide}
                onHoverGuide={setHoveredGuideId}
                onDeleteGuide={removeGuide}
                snapSettings={dimensionSnap}
                snapMarkerStyle={snapMarkerStyle}
                showCuboidAutoDimensions={showCuboidAutoDimensions}
                dimensionKind={dimensionKind}
                onDimensionPlacementChange={handleDimensionPlacementChange}
                onSnapChange={handleSnapChange}
                selectedDimensionId={selectedDimensionId}
                hoveredDimensionId={hoveredDimensionId}
                onAddDimension={handleAddDimension}
                onUpdateDimension={handleUpdateDimension}
                onSelectDimension={selectDimension}
                onHoverDimension={setHoveredDimensionId}
                onDeleteDimension={removeDimension}
                onSegStats={setSegStats}
                activeSegInstance={activeSegInstance}
                highlightSegInstances={highlightSegInstances}
                objectOpacity={objectOpacity}
                showLabels={showLabels}
                labelTextMode={labelTextMode}
                fillMode={fillMode}
                colorMode={colorMode}
                segmentation={canvasSegmentation}
                onSegmentationChange={handleSegmentationChange}
                onFrameLeave={isSequence ? handleFrameLeave : undefined}
                onSelect={handleSelectFromStage}
                onContextMenu={handleCanvasContextMenu}
                onAddCuboid={handleAddCuboid}
                onUpdateCuboid={handleUpdateCuboid}
                onUpdateVector3D={handleUpdateVector3D}
                onAddPoint3D={handleAddPoint3D}
                onAddPolyline3D={handleAddPolyline3D}
                onAddPolygon3D={handleAddPolygon3D}
                onAddKeypoints3D={handleAddKeypoints3D}
                issues={features.issues && showComments ? sceneIssues : []}
                selectedIssueId={selectedIssueId}
                commentDraft={commentDraft}
                isSubmittingComment={createIssueMutation.isPending}
                onPlaceComment={handlePlaceCommentDraft}
                onSelectIssue={handleSelectIssue}
                onSubmitCommentDraft={handleSubmitCommentDraft}
                onCancelCommentDraft={handleCancelCommentDraft}
                topLeftOverlay={pcTopLeftOverlay}
                topRightOverlay={pcTopRightOverlay}
                bottomLeftOverlay={
                  <ToolHintsOverlay
                    activeTool={activeTool}
                    segScope={segSelectionScope}
                    onSegScopeChange={setSegSelectionScope}
                    variant={toolVariant}
                    placementStatus={dimensionPlacementStatus}
                    helpOverride={toolHelpOverride}
                  />
                }
              />
              {mediaError || (isSequence && sequenceFrames.status === 'error') ? (
                <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/40">
                  <div className="flex flex-col items-center gap-3">
                    <AlertCircle className="h-8 w-8 text-white" />
                    <p className="text-sm text-white/80">
                      {isSequence
                        ? t('annotate.sequence.frameError', {frame: currentFrame + 1})
                        : t('annotate.mediaError')}
                    </p>
                    <button
                      type="button"
                      className="rounded bg-white/10 px-3 py-1 text-sm text-white hover:bg-white/20"
                      onClick={() =>
                        isSequence
                          ? sequenceFrames.retry()
                          : setMediaReloadKey(k => k + 1)
                      }
                    >
                      {t('annotate.mediaRetry')}
                    </button>
                  </div>
                </div>
              ) : null}
              {sequenceInvalid ? (
                <div
                  role="alert"
                  className="absolute inset-0 z-20 flex items-center justify-center bg-black/60"
                >
                  <div className="flex max-w-sm flex-col items-center gap-3 text-center">
                    <AlertCircle className="h-8 w-8 text-white" />
                    <p className="text-sm text-white/80">
                      {t('annotate.sequence.invalid')}
                    </p>
                  </div>
                </div>
              ) : null}
              {uvRegOpen && textureUrl && textureBitmap && (
                <TextureRegistrationPanel
                  textureUrl={textureUrl}
                  imageWidth={textureBitmap.width}
                  imageHeight={textureBitmap.height}
                  points={uvRegPoints}
                  pendingWorld={uvRegPendingWorld}
                  pendingPx={uvRegPendingPx}
                  reprojError={uvRegError}
                  onPickPixel={handlePickPixel}
                  onRemovePoint={handleRemoveUvRegPoint}
                  onReset={handleResetUvReg}
                  onSave={() => void handleSaveUvReg()}
                  onCancel={handleCloseUvReg}
                  saving={uvRegSaving}
                />
              )}
            </div>
            {isSequence && (
              <TimelinePanel
                annotations={annotations}
                classes={classes}
                totalFrames={sequenceFrameCount}
                currentFrame={currentFrame}
                fps={sequenceFps}
                isPlaying={isPlaying}
                selectedIds={selectedIds}
                readyFrames={sequenceFrames.readyFrames}
                segmentationFrames={segmentationFrames}
                sampleTags={sampleTags}
                tagMetas={tagMetas}
                onSeek={handleSeekFrame}
                onTogglePlay={handleTogglePlay}
                onSelectObject={selectAnnotation}
              />
            )}
          </div>
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={t('annotate.resizeSidebar')}
            className="w-1 shrink-0 cursor-col-resize bg-border transition-colors hover:bg-primary/40"
            onPointerDown={e => {
              e.preventDefault();
              handleSidebarResizeStart(e.clientX);
            }}
          />
          <aside
            style={{width: sidebarWidth}}
            className="@container/tabs flex shrink-0 flex-col bg-sidebar"
          >
            <Tabs
              value={shownSidebarTab}
              onValueChange={setSidebarTab}
              className="flex min-h-0 flex-1 flex-col gap-0"
            >
              {/* 사이드바가 좁아지면 라벨과 아이콘을 함께 보여줄 폭이 없다. 컨테이너
                쿼리로 넓을 땐 아이콘+텍스트, 좁으면 텍스트만, 더 좁으면 아이콘만
                남기고(hover 시 title 툴팁) 접근성 이름은 aria-label로 유지한다. */}
              {/* 속성은 오브젝트 탭 하단에 상주하므로 전용 속성 탭이 없다. */}
              <TabsList
                className={cn(
                  'm-2 grid h-9 w-auto',
                  GRID_COLS[4 + Number(features.issues)]
                )}
              >
                <TabsTrigger
                  value="objects"
                  aria-label={t('annotate.tabs.objects')}
                  title={t('annotate.tabs.objects')}
                  className="min-w-0 gap-1 px-1 text-xs"
                >
                  <Boxes className={TAB_ICON_CLASS} />
                  <span className={TAB_LABEL_CLASS}>{t('annotate.tabs.objects')}</span>
                </TabsTrigger>
                <TabsTrigger
                  value="classes"
                  aria-label={t('annotate.tabs.classes')}
                  title={t('annotate.tabs.classes')}
                  className="min-w-0 gap-1 px-1 text-xs"
                >
                  <Shapes className={TAB_ICON_CLASS} />
                  <span className={TAB_LABEL_CLASS}>{t('annotate.tabs.classes')}</span>
                </TabsTrigger>
                {/* 포인트 클라우드는 샘플 단위 속성이 태그 말고도 있어(텍스처) 하나의
                  "샘플" 탭으로 묶고, 그 안에서 서브탭으로 나눈다. */}
                {sampleSubtabs.length > 0 && (
                  <TabsTrigger
                    value="sample"
                    aria-label={t('annotate.tabs.sample')}
                    title={t('annotate.tabs.sample')}
                    className="min-w-0 gap-1 px-1 text-xs"
                  >
                    <FileBox className={TAB_ICON_CLASS} />
                    <span className={TAB_LABEL_CLASS}>{t('annotate.tabs.sample')}</span>
                  </TabsTrigger>
                )}
                {features.issues && (
                  <TabsTrigger
                    value="issues"
                    aria-label={t('annotate.tabs.issues')}
                    title={t('annotate.tabs.issues')}
                    className="relative min-w-0 gap-1 px-1 text-xs"
                  >
                    <MessagesSquare className={TAB_ICON_CLASS} />
                    <span className={TAB_LABEL_CLASS}>{t('annotate.tabs.issues')}</span>
                    {issues.some(i => i.status === 'open') && (
                      <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-amber-500" />
                    )}
                  </TabsTrigger>
                )}
                <TabsTrigger
                  value="settings"
                  aria-label={t('annotate.tabs.settings')}
                  title={t('annotate.tabs.settings')}
                  className="min-w-0 gap-1 px-1 text-xs"
                >
                  <Settings2 className={TAB_ICON_CLASS} />
                  <span className={TAB_LABEL_CLASS}>{t('annotate.tabs.settings')}</span>
                </TabsTrigger>
              </TabsList>

              <div className="min-h-0 flex-1 overflow-y-auto">
                <TabsContent value="objects" className="mt-0 flex h-full flex-col">
                  {/* 오브젝트 속성은 별도 패널 없이 각 행의 chevron으로 행 아래에
                    접었다 펼친다. 오브젝트 탭 하나에 목록 4종(오브젝트·포인트·
                    치수·가이드)이 모이므로 서브탭으로 나눈다. */}
                  <Tabs
                    value={objectsSubtab}
                    onValueChange={setObjectsSubtab}
                    className="flex min-h-0 flex-1 flex-col gap-0"
                  >
                    <TabsList className={cn(SUBTAB_LIST_CLASS, 'grid-cols-4')}>
                      <TabsTrigger
                        value="objects"
                        aria-label={t('annotate.tabs.objects')}
                        title={t('annotate.tabs.objects')}
                        className={SUBTAB_TRIGGER_CLASS}
                      >
                        <Boxes className={SUBTAB_ICON_CLASS} />
                        <span className={SUBTAB_LABEL_CLASS}>
                          {t('annotate.tabs.objects')}
                        </span>
                      </TabsTrigger>
                      <TabsTrigger
                        value="points"
                        aria-label={t('annotate.tabs.points')}
                        title={t('annotate.tabs.points')}
                        className={SUBTAB_TRIGGER_CLASS}
                      >
                        <Grip className={SUBTAB_ICON_CLASS} />
                        <span className={SUBTAB_LABEL_CLASS}>
                          {t('annotate.tabs.points')}
                        </span>
                      </TabsTrigger>
                      {/* 치수·가이드는 각 도구(D/U)와 같은 아이콘을 써서 툴바와
                              목록이 한눈에 이어지게 한다. */}
                      <TabsTrigger
                        value="dimensions"
                        aria-label={t('annotate.tabs.dimensions')}
                        title={t('annotate.tabs.dimensions')}
                        className={SUBTAB_TRIGGER_CLASS}
                      >
                        <Ruler className={SUBTAB_ICON_CLASS} />
                        <span className={SUBTAB_LABEL_CLASS}>
                          {t('annotate.tabs.dimensions')}
                        </span>
                      </TabsTrigger>
                      <TabsTrigger
                        value="guides"
                        aria-label={t('annotate.tabs.guides')}
                        title={t('annotate.tabs.guides')}
                        className={SUBTAB_TRIGGER_CLASS}
                      >
                        <PenLine className={SUBTAB_ICON_CLASS} />
                        <span className={SUBTAB_LABEL_CLASS}>
                          {t('annotate.tabs.guides')}
                        </span>
                      </TabsTrigger>
                    </TabsList>
                    <div className="min-h-0 flex-1 overflow-y-auto">
                      <TabsContent
                        value="objects"
                        className="mt-0 flex h-full flex-col"
                      >
                        {renderObjectsPanel('objects')}
                      </TabsContent>
                      <TabsContent value="points" className="mt-0 flex h-full flex-col">
                        {renderObjectsPanel('points')}
                      </TabsContent>
                      <TabsContent value="dimensions" className="mt-0">
                        <DimensionsPanel
                          dimensions={storeDimensions}
                          selectedId={selectedDimensionId}
                          unit={dimensionRenderStyle.unit}
                          precision={dimensionRenderStyle.precision}
                          onSelect={selectDimension}
                          onHover={setHoveredDimensionId}
                          onUpdateGeometry={setDimensionGeometry}
                          onUpdate={updateDimension}
                          onDelete={removeDimension}
                        />
                      </TabsContent>
                      <TabsContent value="guides" className="mt-0">
                        <GuidesPanel
                          guides={storeGuides}
                          selectedId={selectedGuideId}
                          onSelect={selectGuide}
                          onHover={setHoveredGuideId}
                          onUpdateGeometry={setGuideGeometry}
                          onUpdate={updateGuide}
                          onDelete={removeGuide}
                        />
                      </TabsContent>
                    </div>
                  </Tabs>
                </TabsContent>

                <TabsContent value="classes" className="mt-0">
                  <ClassesPanel
                    classes={classes}
                    activeClassId={activeClassId}
                    onActiveClassChange={handleActiveClassChange}
                    onCreateClass={handleOpenCreateClass}
                    onEditClass={handleOpenEditClass}
                    hiddenClassIds={hiddenSegClassIds}
                    onToggleClassVisibility={handleToggleSegClassVisibility}
                    labeledClassIds={labeledClassIds}
                    onToggleLabel={toggleSampleLabel}
                  />
                </TabsContent>

                <TabsContent value="sample" className="mt-0 flex h-full flex-col">
                  <Tabs
                    value={shownSampleSubtab}
                    onValueChange={setSampleSubtab}
                    className="flex min-h-0 flex-1 flex-col gap-0"
                  >
                    <TabsList
                      className={cn(SUBTAB_LIST_CLASS, GRID_COLS[sampleSubtabs.length])}
                    >
                      {features.tags && (
                        <TabsTrigger
                          value="tags"
                          aria-label={t('annotate.tabs.tags')}
                          title={t('annotate.tabs.tags')}
                          className={SUBTAB_TRIGGER_CLASS}
                        >
                          <Tags className={SUBTAB_ICON_CLASS} />
                          <span className={SUBTAB_LABEL_CLASS}>
                            {t('annotate.tabs.tags')}
                          </span>
                        </TabsTrigger>
                      )}
                      {!isSequence && (
                        <TabsTrigger
                          value="texture"
                          aria-label={t('annotate.tabs.texture')}
                          title={t('annotate.tabs.texture')}
                          className={SUBTAB_TRIGGER_CLASS}
                        >
                          <ImageIcon className={SUBTAB_ICON_CLASS} />
                          <span className={SUBTAB_LABEL_CLASS}>
                            {t('annotate.tabs.texture')}
                          </span>
                        </TabsTrigger>
                      )}
                      {features.thumbnail && (
                        <TabsTrigger
                          value="thumbnail"
                          aria-label={t('annotate.tabs.thumbnail')}
                          title={t('annotate.tabs.thumbnail')}
                          className={SUBTAB_TRIGGER_CLASS}
                        >
                          <Camera className={SUBTAB_ICON_CLASS} />
                          <span className={SUBTAB_LABEL_CLASS}>
                            {t('annotate.tabs.thumbnail')}
                          </span>
                        </TabsTrigger>
                      )}
                      {!isSequence && (
                        <TabsTrigger
                          value="octree"
                          aria-label={t('annotate.tabs.octree')}
                          title={t('annotate.tabs.octree')}
                          className={SUBTAB_TRIGGER_CLASS}
                        >
                          <Boxes className={SUBTAB_ICON_CLASS} />
                          <span className={SUBTAB_LABEL_CLASS}>
                            {t('annotate.tabs.octree')}
                          </span>
                        </TabsTrigger>
                      )}
                    </TabsList>
                    <div className="min-h-0 flex-1 overflow-y-auto">
                      {features.tags && (
                        <TabsContent value="tags" className="mt-0">
                          {tagsPanelNode}
                        </TabsContent>
                      )}
                      <TabsContent value="texture" className="mt-0">
                        <TexturePanel
                          textureUrl={textureUrl}
                          textureName={textureMeta?.name ?? null}
                          uploading={textureUploading}
                          error={textureError}
                          accept={TEXTURE_UPLOAD_EXTS.map(e => `.${e}`).join(',')}
                          canRegisterUv={
                            !!textureUrl &&
                            !pointCloudInfo?.hasUv &&
                            !!textureBitmap &&
                            !uvRegOpen
                          }
                          hasSavedRegistration={!!savedRegistration}
                          onSelectFile={handleTextureFile}
                          onViewTexture={() => setPointCloudColorMode('texture')}
                          onRemove={() => void handleRemoveTexture()}
                          onStartUvReg={handleOpenUvReg}
                        />
                      </TabsContent>
                      {features.thumbnail && (
                        <TabsContent value="thumbnail" className="mt-0">
                          <ThumbnailPanel
                            thumbnail={sample}
                            capturing={isCapturingSnapshot}
                            deleting={deleteThumbnailMutation.isPending}
                            onCapture={() => void handleCaptureSnapshot()}
                            onDelete={() => void handleDeleteThumbnail()}
                          />
                        </TabsContent>
                      )}
                      <TabsContent value="octree" className="mt-0">
                        <OctreePanel
                          info={
                            octreeMeta
                              ? {
                                  format: octreeMeta.format ?? 'cvpo',
                                  pointCount:
                                    octreeMeta.point_count ??
                                    pointCloudInfo?.pointCount ??
                                    null,
                                  nodeCount: octreeMeta.node_count ?? null,
                                  span: octreeMeta.span ?? null,
                                  fileSize: octreeMeta.file_size ?? null,
                                  attributes: [
                                    pointCloudInfo?.hasColors ? 'RGB' : '',
                                    pointCloudInfo?.hasIntensity
                                      ? t('annotate.colorView.intensity')
                                      : '',
                                    pointCloudInfo?.hasClassification
                                      ? t('annotate.octreeInfo.classification')
                                      : '',
                                  ].filter(Boolean),
                                }
                              : null
                          }
                          streaming={isStreamingOpen}
                          shownPoints={lodShownPoints}
                          canBuild={canBuildOctree}
                          buildPercent={octreeBuildPercent}
                          onBuild={() => void handleBuildOctree()}
                          onSwitchToFull={handleSwitchToFullLoad}
                          onSwitchToStreaming={handleSwitchToStreaming}
                          deleting={deleteOctreeMutation.isPending}
                          onDelete={() => void handleDeleteOctree()}
                        />
                      </TabsContent>
                    </div>
                  </Tabs>
                </TabsContent>

                {features.issues && (
                  <TabsContent value="issues" className="mt-0 h-full">
                    <IssuesPanel
                      issues={issues}
                      selectedIssueId={selectedIssueId}
                      currentUserId={currentUserId}
                      onSelectIssue={handleSelectIssue}
                      onSetStatus={handleSetIssueStatus}
                      onDeleteIssue={handleDeleteIssue}
                      onSeekFrame={isSequence ? handleSeekFrame : undefined}
                    />
                  </TabsContent>
                )}

                <TabsContent value="settings" className="mt-0">
                  <DisplaySettingsPanel
                    pointCloud={pcDisplayControls}
                    showCommentsToggle={features.issues}
                  />
                </TabsContent>
              </div>
            </Tabs>
          </aside>
        </div>
        <EditorFooter
          annotationCount={annotations.length}
          scale={pcZoomPct / 100}
          minScale={zoomLimits.minPct / 100}
          maxScale={zoomLimits.maxPct / 100}
          onScaleChange={handleScaleChange}
          onFitToScreen={handleFitToScreen}
          sampleStatus={saveStatus}
          snap={snapPoint}
          snapUnit={dimensionUnit}
          snapPrecision={dimensionPrecision}
          pointCloudStats={
            segStats
              ? {
                  total: segStats.total,
                  labeled: segStats.labeled,
                  byClass: segStats.byClass.map(e => ({
                    name: classes.find(c => c.id === e.classId)?.name ?? e.classId,
                    count: e.count,
                  })),
                }
              : undefined
          }
        />

        <LabelImportDialog
          open={!!labelImportPending}
          onOpenChange={open => {
            if (!open) setLabelImportPending(null);
          }}
          values={labelImportPending?.values ?? []}
          classes={classes.filter(c => c.geometry_type === 'point_segmentation')}
          defaultMapping={labelImportPending?.defaultMapping}
          onConfirm={handleConfirmLabelMapping}
        />

        <AutoSegmentDialog
          open={autoSegOpen}
          onOpenChange={setAutoSegOpen}
          classes={classes.filter(c => c.geometry_type === 'point_segmentation')}
          defaultClassId={activeClassId}
          boundingRadius={pointCloudInfo?.boundingRadius}
          onRun={handleRunAutoSegment}
          hasAutoHidden={autoSegHasHidden}
          onClearHidden={handleClearAutoHidden}
        />

        {/* Post-hoc 3D optimization progress; closing/cancel aborts the run. */}
        <OctreeBuildDialog
          open={octreeBuildPercent !== null}
          percent={octreeBuildPercent ?? 0}
          onCancel={handleCancelOctree}
        />

        {/* Quick add-class flow: opened when a tool with no matching class is
          clicked. Geometry is locked to the triggering tool's shape. */}
        <ClassEditorDialog
          open={classDialogOpen}
          onOpenChange={handleClassDialogOpenChange}
          mode="create"
          name={quickClassForm.name}
          color={quickClassForm.color}
          geometryType={quickClassForm.geometryType}
          hotkey={quickClassForm.hotkey}
          usedHotkeys={classes.filter(c => c.hotkey).map(c => c.hotkey as string)}
          lockGeometry
          onNameChange={v => setQuickClassForm(prev => ({...prev, name: v}))}
          onColorChange={v => setQuickClassForm(prev => ({...prev, color: v}))}
          onHotkeyChange={v => setQuickClassForm(prev => ({...prev, hotkey: v}))}
          keypointPresets={keypointPresets ?? []}
          selectedPresetId={quickClassForm.keypointPresetId}
          onSelectPreset={id =>
            setQuickClassForm(prev => ({...prev, keypointPresetId: id}))
          }
          onManagePresets={onOpenKeypointPresets}
          onSubmit={() => void handleQuickClassSubmit()}
          isSubmitting={createClassMutation.isPending}
        />

        <CanvasContextMenu
          menu={contextMenu}
          annotations={frameAnnotations}
          classes={classes}
          hasClipboard={hasClipboard}
          hasObjects={frameAnnotations.length > 0}
          hasSelection={selectedIds.length > 0}
          selectedIds={realSelectedIds}
          onClose={() => setContextMenu(null)}
          onChangeClass={changeClassReal}
          onToggleLock={toggleLockReal}
          onToggleVisibility={toggleVisibilityReal}
          onDelete={id => deleteReal([id])}
          onCopy={copySelection}
          onCut={() => {
            copySelection();
            deleteReal(selectedIds);
          }}
          onMergeTrack={isSequence ? handleMergeTrack : undefined}
          onDetachTrack={isSequence ? handleDetachTrack : undefined}
          // A cloud's units are metres, so duplicates land in place
          // (gizmo-movable) rather than nudged.
          onDuplicate={() => duplicateSelection()}
          onSelectAll={() => setSelection(frameAnnotations.map(a => a.id))}
          onDeselect={clearSelection}
          onArrange={handleArrange}
          onPaste={() => {
            // Paste at the picked world point under the right-click cursor when
            // known, otherwise fall back to the accumulating stack offset.
            const world = contextMenu?.world;
            const at = world ? {x: world[0], y: world[1], z: world[2]} : undefined;
            pasteClipboard(at ? {at} : undefined);
          }}
          onFitCuboidToPoints={() =>
            pointCloudCanvasRef.current?.fitSelectedCuboidToPoints()
          }
          onSnapCuboidToGround={() =>
            pointCloudCanvasRef.current?.snapSelectedCuboidToGround()
          }
          onPaintCuboidPoints={handlePaintCuboidPoints}
        />

        {/* Classes tab create/edit. Geometry is editable here (unlike quick-add). */}
        <ClassEditorDialog
          open={classEditorOpen}
          onOpenChange={setClassEditorOpen}
          mode={classEditorMode}
          name={classEditorForm.name}
          color={classEditorForm.color}
          geometryType={classEditorForm.geometryType}
          allowedGeometries={allowedClassGeometries}
          editableGeometries={
            classEditorMode === 'edit' ? classGeometryChoices : undefined
          }
          geometryUsage={classEditorMode === 'edit' ? classGeometryUsage : undefined}
          hotkey={classEditorForm.hotkey}
          usedHotkeys={classes
            .filter(c => c.hotkey && c.id !== editingClass?.id)
            .map(c => c.hotkey as string)}
          onNameChange={v => setClassEditorForm(prev => ({...prev, name: v}))}
          onColorChange={v => setClassEditorForm(prev => ({...prev, color: v}))}
          onGeometryTypeChange={v =>
            setClassEditorForm(prev => ({...prev, geometryType: v}))
          }
          onHotkeyChange={v => setClassEditorForm(prev => ({...prev, hotkey: v}))}
          keypointPresets={keypointPresets ?? []}
          selectedPresetId={classEditorForm.keypointPresetId}
          onSelectPreset={id =>
            setClassEditorForm(prev => ({...prev, keypointPresetId: id}))
          }
          onManagePresets={onOpenKeypointPresets}
          onSubmit={() => void handleClassEditorSubmit()}
          isSubmitting={createClassMutation.isPending || updateClassMutation.isPending}
        />

        {features.tags && (
          <TagMetaEditorDialog
            open={tagMetaOpen}
            onOpenChange={setTagMetaOpen}
            mode={tagMetaMode}
            initial={editingTagMeta}
            onSubmit={handleTagMetaSubmit}
            isSubmitting={
              createTagMetaMutation.isPending || updateTagMetaMutation.isPending
            }
          />
        )}

        <ShortcutsDialog
          open={shortcutsOpen}
          onOpenChange={setShortcutsOpen}
          features={toolFeatures}
          sequence={isSequence}
        />
        <RawDataDialog
          open={rawDataOpen}
          onOpenChange={setRawDataOpen}
          sample={sample}
          classes={classes}
          items={rawItems}
        />
      </div>
    </>
  );
}
