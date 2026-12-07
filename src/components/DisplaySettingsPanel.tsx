import {
  createContext,
  memo,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';

import {
  ChevronRight,
  CircleQuestionMark,
  Eye,
  Hash,
  Layers,
  Magnet,
  Minus,
  Palette,
  PenLine,
  PenTool,
  Plus,
  RotateCcw,
  Ruler,
  Video,
} from 'lucide-react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/ui/alert-dialog';
import {Button} from '@/ui/button';
import {Input} from '@/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/ui/select';
import {Slider} from '@/ui/slider';
import {Switch} from '@/ui/switch';
import {useEditorI18n} from '@/i18n/useEditorI18n';
import {ZOOM_MAX_PCT_RANGE, ZOOM_MIN_PCT_RANGE} from '@/lib/camera-zoom-limits';
import {formatLength, KNOWN_DIMENSION_UNITS} from '@/lib/dimension-geometry';
import type {SnapSource} from '@/lib/dimension-snap';
import {
  DEFAULT_CONTINUOUS_ROTATION,
  DEFAULT_ORBIT_PIVOT_MODE,
  type OrbitPivotMode,
} from '@/lib/orbit-drag';
import type {SegVisibilityMode} from '@/lib/point-cloud-visibility';
import {cn} from '@/ui/cn';
import {DISPLAY_DEFAULTS, useAnnotationEditor} from '@/store/annotation-editor';

/** Snap sources, in the order their toggles read left-to-right. */
const SNAP_SOURCES: readonly SnapSource[] = [
  'cloud',
  'cuboid',
  'vertex',
  'ground',
  'guide',
];

/** 스냅 출처별 라벨 키. 템플릿 리터럴로 만들면 i18n 키 타입 검사를 통과하지 못한다. */
const SNAP_LABEL_KEYS = {
  cloud: 'annotate.display.snap.cloud',
  cuboid: 'annotate.display.snap.cuboid',
  vertex: 'annotate.display.snap.vertex',
  ground: 'annotate.display.snap.ground',
  guide: 'annotate.display.snap.guide',
} as const;

const ORBIT_PIVOT_LABEL_KEYS = {
  click: 'annotate.display.orbitPivotMode.click',
  view: 'annotate.display.orbitPivotMode.view',
  center: 'annotate.display.orbitPivotMode.center',
  origin: 'annotate.display.orbitPivotMode.origin',
} as const;

/** 회전 중심을 2×2 로 놓는 순서. 자주 쓰는 것이 윗줄이다. */
const ORBIT_PIVOT_ORDER: readonly OrbitPivotMode[] = [
  'click',
  'view',
  'center',
  'origin',
];

const SEG_VISIBILITY_LABEL_KEYS = {
  all: 'annotate.segVisibility.all',
  'hide-labeled': 'annotate.segVisibility.hideLabeled',
  'labeled-only': 'annotate.segVisibility.labeledOnly',
} as const;

const SEG_VISIBILITY_ORDER: readonly SegVisibilityMode[] = [
  'all',
  'hide-labeled',
  'labeled-only',
];

/**
 * 치수의 선 굵기 · 글자 · 화살촉을 한 번에 고르는 크기. `medium` 은 기본값과 같다. 세 값이 어느 것과도 맞지
 * 않으면 고른 크기가 없는 것으로 보고 "직접 조정" 이라고 적는다.
 */
const SIZE_PRESETS = {
  small: {dimensionLineWidth: 1, dimensionTextSize: 0.75, dimensionArrowSize: 0.75},
  medium: {
    dimensionLineWidth: DISPLAY_DEFAULTS.dimensionLineWidth,
    dimensionTextSize: DISPLAY_DEFAULTS.dimensionTextSize,
    dimensionArrowSize: DISPLAY_DEFAULTS.dimensionArrowSize,
  },
  large: {dimensionLineWidth: 3, dimensionTextSize: 1.5, dimensionArrowSize: 1.5},
} as const;

type SizePreset = keyof typeof SIZE_PRESETS;

const SIZE_PRESET_ORDER: readonly SizePreset[] = ['small', 'medium', 'large'];

const SIZE_PRESET_LABEL_KEYS = {
  small: 'annotate.display.sizePreset.small',
  medium: 'annotate.display.sizePreset.medium',
  large: 'annotate.display.sizePreset.large',
} as const;

/** 슬라이더가 만든 값은 걸음의 배수라 오차가 작다. 기본값과 같은지는 이 폭 안에서 본다. */
function near(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-6;
}

function matchSizePreset(
  lineWidth: number,
  textSize: number,
  arrowSize: number
): SizePreset | null {
  return (
    SIZE_PRESET_ORDER.find(id => {
      const preset = SIZE_PRESETS[id];
      return (
        near(lineWidth, preset.dimensionLineWidth) &&
        near(textSize, preset.dimensionTextSize) &&
        near(arrowSize, preset.dimensionArrowSize)
      );
    }) ?? null
  );
}

/** 단위 선택 목록에서 "직접 입력" 을 가리키는 값. 실제 단위로는 쓰이지 않는다. */
const CUSTOM_UNIT = '__custom__';

function isKnownUnit(unit: string): boolean {
  return (KNOWN_DIMENSION_UNITS as readonly string[]).includes(unit);
}

/** 형식 묶음의 표기 예에 쓰는 길이(미터). 자릿수마다 값이 달라지고 반올림 경계(…5)에 걸리지 않는다. */
const FORMAT_SAMPLE_METERS = 1.2543;

type SectionId =
  | 'appearance'
  | 'overlays'
  | 'camera'
  | 'visibility'
  | 'dimensionShow'
  | 'style'
  | 'format'
  | 'guides3d'
  | 'snap';

const SECTION_IDS: readonly SectionId[] = [
  'appearance',
  'overlays',
  'camera',
  'visibility',
  'dimensionShow',
  'style',
  'format',
  'guides3d',
  'snap',
];

/** 패널 자체의 상태: 펼친 묶음(한 번에 하나)과 설명 보기. 탭을 오가도 남도록 저장한다. */
interface PanelState {
  open: SectionId | null;
  help: boolean;
}

const PANEL_STORAGE_KEY = 'cvp.annotate.settingsPanel';
const PANEL_DEFAULTS: PanelState = {open: 'appearance', help: false};

function readPanelState(): PanelState {
  if (typeof localStorage === 'undefined') return PANEL_DEFAULTS;
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(PANEL_STORAGE_KEY) ?? 'null'
    );
    if (!parsed || typeof parsed !== 'object') return PANEL_DEFAULTS;
    const {open, help} = parsed as Record<string, unknown>;
    return {
      open:
        open === null
          ? null
          : (SECTION_IDS.find(id => id === open) ?? PANEL_DEFAULTS.open),
      help: help === true,
    };
  } catch {
    return PANEL_DEFAULTS;
  }
}

function writePanelState(state: PanelState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PANEL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota / private-mode write errors
  }
}

/** 3D display controls surfaced in the panel for point cloud samples. */
export interface PointCloudDisplayControls {
  upAxis: 'y' | 'z';
  onUpAxisChange: (axis: 'y' | 'z') => void;
  segVisibilityMode: SegVisibilityMode;
  onSegVisibilityModeChange: (mode: SegVisibilityMode) => void;
  sliceRange: [number, number];
  onSliceRangeChange: (range: [number, number]) => void;
  /** Docked top/front/side ortho views visibility. */
  showOrthoViews?: boolean;
  onShowOrthoViewsChange?: (show: boolean) => void;
  /** Trackball-style orbit that keeps spinning past the vertical poles. */
  continuousRotation?: boolean;
  onContinuousRotationChange?: (enabled: boolean) => void;
  /** What a rotation drag pivots on: origin, cloud center, view center or clicked point. */
  orbitPivotMode?: OrbitPivotMode;
  onOrbitPivotModeChange?: (mode: OrbitPivotMode) => void;
}

/** 설명 보기가 켜졌는지. 줄마다 prop 으로 내리지 않으려고 컨텍스트에 둔다. */
const HelpContext = createContext(false);

/**
 * 접는 묶음. 접혀 있을 때는 제목 옆에 지금 값을 한 줄로 요약하고, 기본값과 다른 설정이 있으면 점을 찍는다.
 * 펼칠 때는 묶음이 화면에 들어오게 스크롤한다(위의 묶음이 접히며 자리가 밀리기 때문이다).
 *
 * 펼친 묶음은 제목이 띠가 되고 본문이 사이드바와 다른 바탕에 놓인다. 제목과 그 아래 설정의 글자 크기가 비슷해
 * 바탕으로 가르지 않으면 어디까지가 펼친 묶음인지 보이지 않는다. 띠와 바탕이 사이드바 끝까지 닿도록 좌우 여백은
 * 패널이 아니라 제목과 본문이 가진다.
 */
function Section({
  icon: Icon,
  title,
  summary,
  changed,
  changedLabel,
  open,
  onToggle,
  children,
}: {
  icon: ComponentType<{className?: string}>;
  title: string;
  summary: string;
  changed: boolean;
  changedLabel: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const bodyId = useId();
  const ref = useRef<HTMLElement>(null);
  const wasOpen = useRef(open);
  useLayoutEffect(() => {
    if (open && !wasOpen.current) ref.current?.scrollIntoView({block: 'nearest'});
    wasOpen.current = open;
  }, [open]);

  return (
    <section ref={ref} className="border-t border-border last:border-b">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
          className={cn(
            'flex min-h-10 w-full items-center gap-1.5 px-3 text-left -outline-offset-2 transition-colors',
            open ? 'bg-sidebar-accent' : 'hover:bg-sidebar-accent/60'
          )}
          onClick={onToggle}
        >
          <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="shrink-0 text-sm font-semibold">{title}</span>
          {changed && (
            <>
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-600 dark:bg-amber-400"
              />
              <span className="sr-only">{changedLabel}</span>
            </>
          )}
          <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground">
            {open ? '' : summary}
          </span>
          <ChevronRight
            className={cn(
              'h-4 w-4 shrink-0 text-muted-foreground transition-transform',
              open && 'rotate-90'
            )}
          />
        </button>
      </h3>
      {open && (
        <div
          id={bodyId}
          className="flex flex-col border-t border-border bg-card px-3 pb-2 pt-1"
        >
          {children}
        </div>
      )}
    </section>
  );
}

/**
 * 설정 한 줄. 설명문은 "설명" 을 켰을 때만 보인다.
 * - `inline`: 이름 옆에 좁은 컨트롤(스위치 · 숫자 입력)
 * - `wrap`: 이름 옆에 놓되 폭이 모자라면 컨트롤이 아랫줄로 내려간다(두 칸짜리 선택)
 * - `stacked`: 이름 아래에 컨트롤을 온 폭으로(슬라이더 · 세 칸 이상의 선택). `value` 는 이름 줄 오른쪽에 적는다
 *
 * `nested` 는 바로 위 설정이 켜져 있을 때만 뜻이 있는 줄이다. 들여 써서 딸린 설정임을 보인다.
 */
function Row({
  label,
  value,
  hint,
  layout = 'inline',
  nested,
  children,
}: {
  label: string;
  value?: string;
  hint?: string;
  layout?: 'inline' | 'wrap' | 'stacked';
  nested?: boolean;
  children: ReactNode;
}) {
  const help = useContext(HelpContext);
  return (
    <div
      className={cn(
        'flex flex-col gap-1 py-1.5',
        nested && 'ml-1.5 border-l border-border pl-2.5'
      )}
    >
      {layout === 'stacked' ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 text-sm leading-5">{label}</span>
            {value !== undefined && (
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                {value}
              </span>
            )}
          </div>
          <div className="flex min-h-5 w-full items-center gap-2">{children}</div>
        </div>
      ) : (
        <div
          className={cn(
            'flex min-h-7 items-center',
            layout === 'wrap' ? 'flex-wrap gap-x-3 gap-y-1.5' : 'justify-between gap-3'
          )}
        >
          <span
            className={cn(
              'text-sm leading-5',
              layout === 'wrap' ? 'mr-auto shrink-0' : 'min-w-0'
            )}
          >
            {label}
          </span>
          <div
            className={cn(
              'flex shrink-0 items-center gap-2',
              layout === 'wrap' && 'ml-auto max-w-full'
            )}
          >
            {children}
          </div>
        </div>
      )}
      {help && hint && (
        <p className="text-xs leading-4 text-muted-foreground">{hint}</p>
      )}
    </div>
  );
}

function ToggleRow({
  label,
  hint,
  nested,
  checked,
  onCheckedChange,
}: {
  label: string;
  hint?: string;
  nested?: boolean;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <Row label={label} hint={hint} nested={nested}>
      <Switch checked={checked} aria-label={label} onCheckedChange={onCheckedChange} />
    </Row>
  );
}

/**
 * Slider with the current value echoed beside its name. Takes an array so the
 * same row serves single-thumb settings and the two-thumb slice range.
 */
function SliderRow({
  label,
  hint,
  nested,
  display,
  values,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  hint?: string;
  nested?: boolean;
  display: string;
  values: number[];
  min: number;
  max: number;
  step: number;
  onChange: (values: number[]) => void;
}) {
  return (
    <Row label={label} value={display} hint={hint} nested={nested} layout="stacked">
      <Slider
        value={values}
        min={min}
        max={max}
        step={step}
        aria-label={label}
        onValueChange={onChange}
      />
    </Row>
  );
}

const SEGMENT_COLUMNS = {
  2: 'grid-cols-2',
  3: 'grid-cols-3',
} as const;

interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

/**
 * Mutually exclusive choices as a segmented control. Two choices sit beside the
 * name; three or more (or a `columns` grid) take the full width under it.
 * `value` 가 `null` 이면 고른 것이 없다(직접 조정한 크기).
 */
function SegmentedRow<T extends string>({
  label,
  hint,
  nested,
  value,
  options,
  columns,
  onChange,
}: {
  label: string;
  hint?: string;
  nested?: boolean;
  value: T | null;
  options: ReadonlyArray<SegmentOption<T>>;
  columns?: keyof typeof SEGMENT_COLUMNS;
  onChange: (value: T) => void;
}) {
  const beside = options.length === 2 && columns === undefined;
  const cols = columns ?? (options.length === 2 ? 2 : 3);
  return (
    <Row label={label} hint={hint} nested={nested} layout={beside ? 'wrap' : 'stacked'}>
      <div
        className={cn(
          'grid gap-0.5 rounded-md border p-0.5',
          SEGMENT_COLUMNS[cols],
          beside ? 'w-44 max-w-full' : 'w-full'
        )}
        role="group"
        aria-label={label}
      >
        {options.map(option => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            className={cn(
              'flex min-h-6 min-w-0 items-center justify-center gap-1 rounded px-1.5 py-0.5 text-xs transition-colors',
              value === option.value
                ? 'bg-primary text-primary-foreground'
                : 'hover:bg-accent'
            )}
            onClick={() => onChange(option.value)}
          >
            {option.icon}
            <span className="truncate">{option.label}</span>
          </button>
        ))}
      </div>
    </Row>
  );
}

/**
 * 지면 높이 입력. 빈 값 = 자동(클라우드 바닥). 입력 중간 상태("-",
 * "5." 등)를 살리기 위해 로컬 드래프트 문자열을 두고, 파싱 가능한 값만
 * 스토어로 보낸다 — 스토어 값으로 드래프트를 되덮으면 타이핑이 끊긴다.
 * "자동" 단추는 값을 적어 둔 동안에만 보인다.
 */
function GridHeightRow({
  label,
  hint,
  autoLabel,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  autoLabel: string;
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  const [draft, setDraft] = useState(value === null ? '' : String(value));
  // 외부에서 자동으로 되돌린 경우(기본값 단추, 샘플 전환)만 드래프트를 비운다 —
  // 렌더 중 이전 값 비교로 처리해 effect 없이 동기화한다.
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    if (value === null) setDraft('');
  }
  return (
    <Row label={label} hint={hint}>
      {value !== null && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2"
          onClick={() => onChange(null)}
        >
          {autoLabel}
        </Button>
      )}
      <Input
        type="number"
        step="any"
        value={draft}
        placeholder={autoLabel}
        aria-label={label}
        className="h-7 w-24 px-2"
        onChange={e => {
          const next = e.target.value;
          setDraft(next);
          if (next.trim() === '') {
            onChange(null);
            return;
          }
          const num = Number(next);
          if (Number.isFinite(num)) onChange(num);
        }}
        onBlur={() => {
          // 파싱 불가한 잔여 입력("-" 등)은 확정값 표기로 정리한다.
          setDraft(value === null ? '' : String(value));
        }}
      />
    </Row>
  );
}

/**
 * 줌 한계(%) 입력. 치는 동안에는 드래프트만 바꾸고 Enter 나 포커스를 옮길 때 범위 안으로 접어 확정한다 —
 * "1500" 을 치는 도중의 "150" 이 한계가 되면 카메라가 그 자리에서 당겨진다.
 */
function PercentInput({
  label,
  value,
  range: [min, max],
  onCommit,
}: {
  label: string;
  value: number;
  range: readonly [number, number];
  onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    setDraft(String(value));
  }
  const commit = () => {
    const num = Number(draft);
    if (draft.trim() === '' || !Number.isFinite(num)) {
      setDraft(String(value));
      return;
    }
    const next = Math.round(Math.max(min, Math.min(max, num)));
    setDraft(String(next));
    if (next !== value) onCommit(next);
  };
  return (
    <Input
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={draft}
      aria-label={label}
      className="no-native-spinner h-7 w-16 px-2 text-right tabular-nums"
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e => {
        if (e.key === 'Enter') commit();
      }}
    />
  );
}

/** 선 끝 모양을 글자 옆에 그려 보인다. 선 하나와 그 끝의 화살촉 또는 사선이다. */
function TerminatorIcon({kind}: {kind: 'arrow' | 'tick'}) {
  return (
    <svg
      viewBox="0 0 24 12"
      aria-hidden="true"
      className="h-3 w-6 shrink-0 fill-none stroke-current"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={kind === 'arrow' ? 'M2 6h20M17 2l5 4-5 4' : 'M2 6h20M16 10l6-8'} />
    </svg>
  );
}

interface DisplaySettingsPanelProps {
  /** Point cloud view controls the editor owns (camera, visibility, slice). */
  pointCloud: PointCloudDisplayControls;
  /** "코멘트 보기" 줄. 코멘트는 host 의 이슈 묶음이 있을 때만 있다. */
  showCommentsToggle?: boolean;
}

/**
 * Canvas display preferences shown as a tab in the annotation sidebar. The nine
 * groups (appearance … snapping) fold, one open at a time; a folded group shows
 * its current values beside the title and a dot when something differs from
 * the defaults. Descriptions stay hidden until "설명" is on. Subscribes to the
 * editor store directly; point cloud extras arrive via the `pointCloud` prop.
 * The enclosing tab panel owns the scroll.
 */
function DisplaySettingsPanel({
  pointCloud,
  showCommentsToggle = true,
}: DisplaySettingsPanelProps) {
  const {t} = useEditorI18n();
  const objectOpacity = useAnnotationEditor(s => s.objectOpacity);
  const showLabels = useAnnotationEditor(s => s.showLabels);
  const labelTextMode = useAnnotationEditor(s => s.labelTextMode);
  const showComments = useAnnotationEditor(s => s.showComments);
  const fillMode = useAnnotationEditor(s => s.fillMode);
  const colorMode = useAnnotationEditor(s => s.colorMode);
  const setObjectOpacity = useAnnotationEditor(s => s.setObjectOpacity);
  const setShowLabels = useAnnotationEditor(s => s.setShowLabels);
  const setLabelTextMode = useAnnotationEditor(s => s.setLabelTextMode);
  const setShowComments = useAnnotationEditor(s => s.setShowComments);
  const setFillMode = useAnnotationEditor(s => s.setFillMode);
  const setColorMode = useAnnotationEditor(s => s.setColorMode);
  const gridOpacity = useAnnotationEditor(s => s.gridOpacity);
  const gridHeight = useAnnotationEditor(s => s.gridHeight);
  const showDimensions = useAnnotationEditor(s => s.showDimensions);
  const showCuboidAutoDimensions = useAnnotationEditor(s => s.showCuboidAutoDimensions);
  const dimensionLineWidth = useAnnotationEditor(s => s.dimensionLineWidth);
  const dimensionTextSize = useAnnotationEditor(s => s.dimensionTextSize);
  const dimensionArrowSize = useAnnotationEditor(s => s.dimensionArrowSize);
  const dimensionTextMode = useAnnotationEditor(s => s.dimensionTextMode);
  const dimensionTerminator = useAnnotationEditor(s => s.dimensionTerminator);
  const dimensionDepthTest = useAnnotationEditor(s => s.dimensionDepthTest);
  const dimensionUnit = useAnnotationEditor(s => s.dimensionUnit);
  const dimensionPrecision = useAnnotationEditor(s => s.dimensionPrecision);
  const showGuides = useAnnotationEditor(s => s.showGuides);
  const guideLineWidth = useAnnotationEditor(s => s.guideLineWidth);
  const dimensionSnap = useAnnotationEditor(s => s.dimensionSnap);
  const snapMarkerScale = useAnnotationEditor(s => s.snapMarkerScale);
  const snapMarkerColorMode = useAnnotationEditor(s => s.snapMarkerColorMode);
  const snapMarkerColor = useAnnotationEditor(s => s.snapMarkerColor);
  const zoomMinPct = useAnnotationEditor(s => s.zoomMinPct);
  const zoomMaxPct = useAnnotationEditor(s => s.zoomMaxPct);
  const setDimensionDisplay = useAnnotationEditor(s => s.setDimensionDisplay);
  const setGridOpacity = useAnnotationEditor(s => s.setGridOpacity);
  const setGridHeight = useAnnotationEditor(s => s.setGridHeight);

  const [panel, setPanel] = useState(readPanelState);
  const updatePanel = (patch: Partial<PanelState>) => {
    const next = {...panel, ...patch};
    setPanel(next);
    writePanelState(next);
  };
  const [resetOpen, setResetOpen] = useState(false);

  const sizePreset = matchSizePreset(
    dimensionLineWidth,
    dimensionTextSize,
    dimensionArrowSize
  );
  // 크기를 직접 조정해 둔 채로 열면 슬라이더가 보여야 눌린 크기가 없는 까닭을 알 수 있다.
  const [fineTune, setFineTune] = useState(sizePreset === null);
  // 목록에 없는 단위를 쓰고 있거나 "직접 입력" 을 고른 동안 글상자를 보인다.
  const [customUnitPicked, setCustomUnitPicked] = useState(false);
  const customUnit = customUnitPicked || !isKnownUnit(dimensionUnit);

  const showOrthoViews = pointCloud.showOrthoViews ?? true;
  const continuousRotation =
    pointCloud.continuousRotation ?? DEFAULT_CONTINUOUS_ROTATION;
  const orbitPivotMode = pointCloud.orbitPivotMode ?? DEFAULT_ORBIT_PIVOT_MODE;
  const [sliceLow, sliceHigh] = pointCloud.sliceRange;
  const sliced = !near(sliceLow, 0) || !near(sliceHigh, 1);

  const percent = (ratio: number) => `${Math.round(ratio * 100)}%`;
  const onOff = (on: boolean) =>
    on ? t('annotate.display.on') : t('annotate.display.off');
  const join = (...parts: Array<string | false>) => parts.filter(Boolean).join(' · ');

  const fillLabel =
    fillMode === 'outline'
      ? t('annotate.display.fillMode.outline')
      : t('annotate.display.summary.fill', {value: percent(objectOpacity)});
  const colorLabel =
    colorMode === 'instance'
      ? t('annotate.display.colorMode.instance')
      : t('annotate.display.colorMode.class');
  const upAxisLabel =
    pointCloud.upAxis === 'z' ? t('annotate.upAxis.z') : t('annotate.upAxis.y');
  const sliceText = `${Math.round(sliceLow * 100)}–${Math.round(sliceHigh * 100)}%`;
  const sizeLabel = sizePreset
    ? t(SIZE_PRESET_LABEL_KEYS[sizePreset])
    : t('annotate.display.sizePreset.custom');
  const terminatorLabel =
    dimensionTerminator === 'tick'
      ? t('annotate.display.terminator.tick')
      : t('annotate.display.terminator.arrow');
  const formatSample = formatLength(
    FORMAT_SAMPLE_METERS,
    dimensionUnit,
    dimensionPrecision
  );
  const snapOn = SNAP_SOURCES.filter(source => dimensionSnap[source]);

  // 기본값과 다른 설정이 있는 묶음. 위쪽 방향은 취향이 아니라 데이터의 성질이라 세지 않는다.
  const changed: Record<SectionId, boolean> = {
    appearance:
      fillMode !== DISPLAY_DEFAULTS.fillMode ||
      colorMode !== DISPLAY_DEFAULTS.colorMode ||
      !near(objectOpacity, DISPLAY_DEFAULTS.objectOpacity),
    overlays:
      showLabels !== DISPLAY_DEFAULTS.showLabels ||
      labelTextMode !== DISPLAY_DEFAULTS.labelTextMode ||
      (showCommentsToggle && showComments !== DISPLAY_DEFAULTS.showComments),
    camera:
      !showOrthoViews ||
      continuousRotation !== DEFAULT_CONTINUOUS_ROTATION ||
      orbitPivotMode !== DEFAULT_ORBIT_PIVOT_MODE ||
      zoomMinPct !== DISPLAY_DEFAULTS.zoomMinPct ||
      zoomMaxPct !== DISPLAY_DEFAULTS.zoomMaxPct,
    visibility:
      pointCloud.segVisibilityMode !== 'all' ||
      sliced ||
      gridHeight !== null ||
      !near(gridOpacity, DISPLAY_DEFAULTS.gridOpacity),
    dimensionShow:
      showDimensions !== DISPLAY_DEFAULTS.showDimensions ||
      showCuboidAutoDimensions !== DISPLAY_DEFAULTS.showCuboidAutoDimensions ||
      dimensionDepthTest !== DISPLAY_DEFAULTS.dimensionDepthTest,
    style:
      sizePreset !== 'medium' ||
      dimensionTerminator !== DISPLAY_DEFAULTS.dimensionTerminator ||
      dimensionTextMode !== DISPLAY_DEFAULTS.dimensionTextMode,
    format:
      dimensionUnit !== DISPLAY_DEFAULTS.dimensionUnit ||
      dimensionPrecision !== DISPLAY_DEFAULTS.dimensionPrecision,
    guides3d:
      showGuides !== DISPLAY_DEFAULTS.showGuides ||
      !near(guideLineWidth, DISPLAY_DEFAULTS.guideLineWidth),
    snap:
      SNAP_SOURCES.some(
        source => dimensionSnap[source] !== DISPLAY_DEFAULTS.dimensionSnap[source]
      ) ||
      snapMarkerColorMode !== DISPLAY_DEFAULTS.snapMarkerColorMode ||
      !near(snapMarkerScale, DISPLAY_DEFAULTS.snapMarkerScale),
  };
  const anyChanged = SECTION_IDS.some(id => changed[id]);

  const resetAll = () => {
    setDimensionDisplay({
      ...DISPLAY_DEFAULTS,
      dimensionSnap: {...DISPLAY_DEFAULTS.dimensionSnap},
    });
    setGridHeight(null);
    pointCloud.onShowOrthoViewsChange?.(true);
    pointCloud.onContinuousRotationChange?.(DEFAULT_CONTINUOUS_ROTATION);
    pointCloud.onOrbitPivotModeChange?.(DEFAULT_ORBIT_PIVOT_MODE);
    pointCloud.onSegVisibilityModeChange('all');
    pointCloud.onSliceRangeChange([0, 1]);
    setFineTune(false);
    setCustomUnitPicked(false);
  };

  const section = (id: SectionId) => ({
    open: panel.open === id,
    changed: changed[id],
    changedLabel: t('annotate.display.changed'),
    onToggle: () => updatePanel({open: panel.open === id ? null : id}),
  });

  return (
    <HelpContext.Provider value={panel.help}>
      <div className="flex flex-col py-3">
        <div className="flex items-center justify-between gap-2 px-3 pb-3">
          <Button
            type="button"
            variant={panel.help ? 'default' : 'outline'}
            size="sm"
            aria-pressed={panel.help}
            onClick={() => updatePanel({help: !panel.help})}
          >
            <CircleQuestionMark />
            {t('annotate.display.help')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!anyChanged}
            onClick={() => setResetOpen(true)}
          >
            <RotateCcw />
            {t('annotate.display.reset')}
          </Button>
        </div>

        <Section
          {...section('appearance')}
          icon={Palette}
          title={t('annotate.display.sections.appearance')}
          summary={join(fillLabel, colorLabel)}
        >
          <SegmentedRow
            label={t('annotate.display.fill')}
            hint={t('annotate.display.fillHint')}
            value={fillMode}
            options={[
              {value: 'fill', label: t('annotate.display.fillMode.fill')},
              {value: 'outline', label: t('annotate.display.fillMode.outline')},
            ]}
            onChange={setFillMode}
          />
          {fillMode === 'fill' && (
            <SliderRow
              nested
              label={t('annotate.display.opacity')}
              hint={t('annotate.display.opacityHint')}
              display={percent(objectOpacity)}
              values={[objectOpacity]}
              min={0}
              max={1}
              step={0.05}
              onChange={vals => setObjectOpacity(vals[0] ?? objectOpacity)}
            />
          )}
          <SegmentedRow
            label={t('annotate.display.colorBy')}
            hint={t('annotate.display.colorByHint')}
            value={colorMode}
            options={[
              {value: 'class', label: t('annotate.display.colorMode.class')},
              {value: 'instance', label: t('annotate.display.colorMode.instance')},
            ]}
            onChange={setColorMode}
          />
        </Section>

        <Section
          {...section('overlays')}
          icon={Layers}
          title={t('annotate.display.sections.overlays')}
          summary={join(
            t('annotate.display.summary.labels', {state: onOff(showLabels)}),
            showCommentsToggle &&
              t('annotate.display.summary.comments', {state: onOff(showComments)})
          )}
        >
          <ToggleRow
            label={t('annotate.display.labels')}
            hint={t('annotate.display.labelsHint')}
            checked={showLabels}
            onCheckedChange={setShowLabels}
          />
          {showLabels && (
            <SegmentedRow
              nested
              label={t('annotate.display.labelTextMode')}
              hint={t('annotate.display.labelTextModeHint')}
              value={labelTextMode}
              options={[
                {
                  value: 'billboard',
                  label: t('annotate.display.textMode.billboard'),
                },
                {
                  value: 'horizontal',
                  label: t('annotate.display.textMode.horizontal'),
                },
              ]}
              onChange={setLabelTextMode}
            />
          )}
          {showCommentsToggle && (
            <ToggleRow
              label={t('annotate.display.comments')}
              hint={t('annotate.display.commentsHint')}
              checked={showComments}
              onCheckedChange={setShowComments}
            />
          )}
        </Section>

        <Section
          {...section('camera')}
          icon={Video}
          title={t('annotate.display.sections.camera')}
          summary={join(upAxisLabel, t(ORBIT_PIVOT_LABEL_KEYS[orbitPivotMode]))}
        >
          <SegmentedRow
            label={t('annotate.upAxis.label')}
            hint={t('annotate.upAxis.hint')}
            value={pointCloud.upAxis}
            options={[
              {value: 'y', label: t('annotate.upAxis.y')},
              {value: 'z', label: t('annotate.upAxis.z')},
            ]}
            onChange={pointCloud.onUpAxisChange}
          />
          <ToggleRow
            label={t('annotate.display.orthoViews')}
            hint={t('annotate.display.orthoViewsHint')}
            checked={showOrthoViews}
            onCheckedChange={checked => pointCloud.onShowOrthoViewsChange?.(checked)}
          />
          <SegmentedRow
            label={t('annotate.display.orbitPivot')}
            hint={t('annotate.display.orbitPivotHint')}
            value={orbitPivotMode}
            columns={2}
            options={ORBIT_PIVOT_ORDER.map(mode => ({
              value: mode,
              label: t(ORBIT_PIVOT_LABEL_KEYS[mode]),
            }))}
            onChange={mode => pointCloud.onOrbitPivotModeChange?.(mode)}
          />
          <ToggleRow
            label={t('annotate.display.continuousRotation')}
            hint={t('annotate.display.continuousRotationHint')}
            checked={continuousRotation}
            onCheckedChange={checked =>
              pointCloud.onContinuousRotationChange?.(checked)
            }
          />
          <Row
            label={t('annotate.display.zoomRange')}
            hint={t('annotate.display.zoomRangeHint')}
            layout="wrap"
          >
            <PercentInput
              label={t('annotate.display.zoomMinPct')}
              value={zoomMinPct}
              range={ZOOM_MIN_PCT_RANGE}
              onCommit={value => setDimensionDisplay({zoomMinPct: value})}
            />
            <span aria-hidden="true" className="text-xs text-muted-foreground">
              –
            </span>
            <PercentInput
              label={t('annotate.display.zoomMaxPct')}
              value={zoomMaxPct}
              range={ZOOM_MAX_PCT_RANGE}
              onCommit={value => setDimensionDisplay({zoomMaxPct: value})}
            />
            <span aria-hidden="true" className="text-xs text-muted-foreground">
              %
            </span>
          </Row>
        </Section>

        <Section
          {...section('visibility')}
          icon={Eye}
          title={t('annotate.display.sections.visibility')}
          summary={join(
            t(SEG_VISIBILITY_LABEL_KEYS[pointCloud.segVisibilityMode]),
            sliced && t('annotate.display.summary.slice', {value: sliceText}),
            t('annotate.display.summary.grid', {value: percent(gridOpacity)})
          )}
        >
          <SegmentedRow
            label={t('annotate.segVisibility.label')}
            hint={t('annotate.segVisibility.hint')}
            value={pointCloud.segVisibilityMode}
            options={SEG_VISIBILITY_ORDER.map(mode => ({
              value: mode,
              label: t(SEG_VISIBILITY_LABEL_KEYS[mode]),
            }))}
            onChange={pointCloud.onSegVisibilityModeChange}
          />
          <SliderRow
            label={t('annotate.slice.label')}
            hint={t('annotate.slice.hint')}
            display={sliceText}
            values={pointCloud.sliceRange}
            min={0}
            max={1}
            step={0.01}
            onChange={vals =>
              pointCloud.onSliceRangeChange([vals[0] ?? 0, vals[1] ?? 1])
            }
          />
          <SliderRow
            label={t('annotate.display.gridOpacity')}
            hint={t('annotate.display.gridOpacityHint')}
            display={percent(gridOpacity)}
            values={[gridOpacity]}
            min={0}
            max={1}
            step={0.05}
            onChange={vals => setGridOpacity(vals[0] ?? gridOpacity)}
          />
          <GridHeightRow
            label={t('annotate.display.gridHeight')}
            hint={t('annotate.display.gridHeightHint')}
            autoLabel={t('annotate.display.gridHeightAuto')}
            value={gridHeight}
            onChange={setGridHeight}
          />
        </Section>

        <Section
          {...section('dimensionShow')}
          icon={Ruler}
          title={t('annotate.display.sections.dimensionShow')}
          summary={onOff(showDimensions)}
        >
          <ToggleRow
            label={t('annotate.display.showDimensions')}
            hint={t('annotate.display.showDimensionsHint')}
            checked={showDimensions}
            onCheckedChange={v => setDimensionDisplay({showDimensions: v})}
          />
          <ToggleRow
            label={t('annotate.display.cuboidAutoDimensions')}
            hint={t('annotate.display.cuboidAutoDimensionsHint')}
            checked={showCuboidAutoDimensions}
            onCheckedChange={v => setDimensionDisplay({showCuboidAutoDimensions: v})}
          />
          <ToggleRow
            label={t('annotate.display.dimensionDepthTest')}
            hint={t('annotate.display.dimensionDepthTestHint')}
            checked={dimensionDepthTest}
            onCheckedChange={v => setDimensionDisplay({dimensionDepthTest: v})}
          />
        </Section>

        <Section
          {...section('style')}
          icon={PenTool}
          title={t('annotate.display.sections.style')}
          summary={join(sizeLabel, terminatorLabel)}
        >
          <SegmentedRow
            label={t('annotate.display.dimensionSize')}
            hint={t('annotate.display.dimensionSizeHint')}
            value={sizePreset}
            options={SIZE_PRESET_ORDER.map(id => ({
              value: id,
              label: t(SIZE_PRESET_LABEL_KEYS[id]),
            }))}
            onChange={id => setDimensionDisplay({...SIZE_PRESETS[id]})}
          />
          <button
            type="button"
            aria-expanded={fineTune}
            className="flex min-h-7 items-center gap-1 self-start text-xs text-muted-foreground hover:text-foreground"
            onClick={() => setFineTune(!fineTune)}
          >
            <ChevronRight
              className={cn(
                'h-3.5 w-3.5 shrink-0 transition-transform',
                fineTune && 'rotate-90'
              )}
            />
            {t('annotate.display.fineTune')}
          </button>
          {fineTune && (
            <>
              <SliderRow
                nested
                label={t('annotate.display.dimensionLineWidth')}
                display={`${dimensionLineWidth}px`}
                values={[dimensionLineWidth]}
                min={1}
                max={8}
                step={1}
                onChange={vals =>
                  setDimensionDisplay({
                    dimensionLineWidth: vals[0] ?? dimensionLineWidth,
                  })
                }
              />
              <SliderRow
                nested
                label={t('annotate.display.dimensionTextSize')}
                display={`${dimensionTextSize.toFixed(2)}x`}
                values={[dimensionTextSize]}
                min={0.25}
                max={4}
                step={0.05}
                onChange={vals =>
                  setDimensionDisplay({
                    dimensionTextSize: vals[0] ?? dimensionTextSize,
                  })
                }
              />
              <SliderRow
                nested
                label={t('annotate.display.dimensionArrowSize')}
                display={`${dimensionArrowSize.toFixed(2)}x`}
                values={[dimensionArrowSize]}
                min={0.25}
                max={4}
                step={0.05}
                onChange={vals =>
                  setDimensionDisplay({
                    dimensionArrowSize: vals[0] ?? dimensionArrowSize,
                  })
                }
              />
            </>
          )}
          <SegmentedRow
            label={t('annotate.display.dimensionTerminator')}
            hint={t('annotate.display.dimensionTerminatorHint')}
            value={dimensionTerminator}
            options={[
              {
                value: 'arrow',
                label: t('annotate.display.terminator.arrow'),
                icon: <TerminatorIcon kind="arrow" />,
              },
              {
                value: 'tick',
                label: t('annotate.display.terminator.tick'),
                icon: <TerminatorIcon kind="tick" />,
              },
            ]}
            onChange={v => setDimensionDisplay({dimensionTerminator: v})}
          />
          <SegmentedRow
            label={t('annotate.display.dimensionTextMode')}
            hint={t('annotate.display.dimensionTextModeHint')}
            value={dimensionTextMode}
            options={[
              {value: 'plane', label: t('annotate.display.textMode.plane')},
              {
                value: 'billboard',
                label: t('annotate.display.textMode.billboard'),
              },
            ]}
            onChange={v => setDimensionDisplay({dimensionTextMode: v})}
          />
        </Section>

        <Section
          {...section('format')}
          icon={Hash}
          title={t('annotate.display.sections.format')}
          summary={formatSample}
        >
          <Row label={t('annotate.display.formatPreview')}>
            <output className="rounded bg-accent px-1.5 py-0.5 text-xs tabular-nums">
              {formatSample}
            </output>
          </Row>
          <Row
            label={t('annotate.display.dimensionUnit')}
            hint={t('annotate.display.dimensionUnitHint')}
            layout="wrap"
          >
            {customUnit && (
              <Input
                value={dimensionUnit}
                maxLength={8}
                aria-label={t('annotate.display.dimensionUnitCustomInput')}
                className="h-7 w-16 px-2"
                onChange={e => {
                  // 적는 도중의 글자가 목록의 단위("m")와 같아져도 글상자를 거두지 않는다.
                  setCustomUnitPicked(true);
                  setDimensionDisplay({dimensionUnit: e.target.value.trim()});
                }}
              />
            )}
            <Select
              value={customUnit ? CUSTOM_UNIT : dimensionUnit}
              onValueChange={v => {
                setCustomUnitPicked(v === CUSTOM_UNIT);
                if (v !== CUSTOM_UNIT) setDimensionDisplay({dimensionUnit: v});
              }}
            >
              <SelectTrigger
                className="h-7 w-24 shrink-0 px-2"
                aria-label={t('annotate.display.dimensionUnit')}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {KNOWN_DIMENSION_UNITS.map(unit => (
                  <SelectItem key={unit} value={unit}>
                    {unit}
                  </SelectItem>
                ))}
                <SelectItem value={CUSTOM_UNIT}>
                  {t('annotate.display.dimensionUnitCustom')}
                </SelectItem>
              </SelectContent>
            </Select>
          </Row>
          <Row
            label={t('annotate.display.dimensionPrecision')}
            hint={t('annotate.display.dimensionPrecisionHint')}
          >
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-7"
              aria-label={t('annotate.display.precisionDecrease')}
              disabled={dimensionPrecision <= 0}
              onClick={() =>
                setDimensionDisplay({dimensionPrecision: dimensionPrecision - 1})
              }
            >
              <Minus />
            </Button>
            <span className="w-4 text-center text-sm tabular-nums">
              {dimensionPrecision}
            </span>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-7"
              aria-label={t('annotate.display.precisionIncrease')}
              disabled={dimensionPrecision >= 6}
              onClick={() =>
                setDimensionDisplay({dimensionPrecision: dimensionPrecision + 1})
              }
            >
              <Plus />
            </Button>
          </Row>
        </Section>

        <Section
          {...section('guides3d')}
          icon={PenLine}
          title={t('annotate.display.sections.guides3d')}
          summary={join(onOff(showGuides), showGuides && `${guideLineWidth}px`)}
        >
          <ToggleRow
            label={t('annotate.display.showGuides')}
            hint={t('annotate.display.showGuidesHint')}
            checked={showGuides}
            onCheckedChange={v => setDimensionDisplay({showGuides: v})}
          />
          {showGuides && (
            <SliderRow
              nested
              label={t('annotate.display.guideLineWidth')}
              display={`${guideLineWidth}px`}
              values={[guideLineWidth]}
              min={1}
              max={8}
              step={0.5}
              onChange={vals =>
                setDimensionDisplay({guideLineWidth: vals[0] ?? guideLineWidth})
              }
            />
          )}
        </Section>

        <Section
          {...section('snap')}
          icon={Magnet}
          title={t('annotate.display.sections.snap')}
          summary={
            snapOn.length > 0
              ? snapOn.map(source => t(SNAP_LABEL_KEYS[source])).join('·')
              : t('annotate.display.snapNone')
          }
        >
          <Row
            label={t('annotate.display.dimensionSnap')}
            hint={t('annotate.display.dimensionSnapHint')}
            layout="stacked"
          >
            <div
              className="flex flex-wrap gap-1.5"
              role="group"
              aria-label={t('annotate.display.dimensionSnap')}
            >
              {SNAP_SOURCES.map(source => (
                <Button
                  key={source}
                  type="button"
                  variant={dimensionSnap[source] ? 'default' : 'outline'}
                  size="sm"
                  className="rounded-full px-3"
                  aria-pressed={dimensionSnap[source]}
                  onClick={() =>
                    setDimensionDisplay({
                      dimensionSnap: {
                        ...dimensionSnap,
                        [source]: !dimensionSnap[source],
                      },
                    })
                  }
                >
                  {t(SNAP_LABEL_KEYS[source])}
                </Button>
              ))}
            </div>
          </Row>
          <SegmentedRow
            label={t('annotate.display.snapMarkerColor')}
            hint={t('annotate.display.snapMarkerColorHint')}
            value={snapMarkerColorMode}
            options={[
              {value: 'auto', label: t('annotate.display.snapMarkerColorMode.auto')},
              {
                value: 'custom',
                label: t('annotate.display.snapMarkerColorMode.custom'),
              },
            ]}
            onChange={v => setDimensionDisplay({snapMarkerColorMode: v})}
          />
          {snapMarkerColorMode === 'custom' && (
            <Row nested label={t('annotate.display.snapMarkerColorPick')}>
              <input
                type="color"
                value={snapMarkerColor}
                aria-label={t('annotate.display.snapMarkerColorPick')}
                className="h-7 w-10 cursor-pointer rounded border bg-transparent"
                onChange={e => setDimensionDisplay({snapMarkerColor: e.target.value})}
              />
            </Row>
          )}
          <SliderRow
            label={t('annotate.display.snapMarkerScale')}
            display={`${snapMarkerScale.toFixed(2)}x`}
            values={[snapMarkerScale]}
            min={0.25}
            max={4}
            step={0.05}
            onChange={vals =>
              setDimensionDisplay({snapMarkerScale: vals[0] ?? snapMarkerScale})
            }
          />
        </Section>

        <AlertDialog open={resetOpen} onOpenChange={setResetOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t('annotate.display.resetConfirm.title')}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {t('annotate.display.resetConfirm.description')}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>
                {t('annotate.display.resetConfirm.cancel')}
              </AlertDialogCancel>
              <AlertDialogAction onClick={resetAll}>
                {t('annotate.display.resetConfirm.confirm')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </HelpContext.Provider>
  );
}

export default memo(DisplaySettingsPanel);
