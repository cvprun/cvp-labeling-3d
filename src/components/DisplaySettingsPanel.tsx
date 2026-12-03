import {memo, useState, type ComponentType, type ReactNode} from 'react';

import {
  Eye,
  Hash,
  Layers,
  Magnet,
  Palette,
  PenLine,
  PenTool,
  Ruler,
  Video,
} from 'lucide-react';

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
import {KNOWN_DIMENSION_UNITS} from '@/lib/dimension-geometry';
import type {SnapSource} from '@/lib/dimension-snap';
import {DEFAULT_ORBIT_PIVOT_MODE, type OrbitPivotMode} from '@/lib/orbit-drag';
import type {SegVisibilityMode} from '@/lib/point-cloud-visibility';
import {cn} from '@/ui/cn';
import {useAnnotationEditor} from '@/store/annotation-editor';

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

/** Heading (icon + title) over a divided list of rows. Matches the other sidebar
 *  tabs' flat look (no card); the section icon anchors each group visually. */
function SettingsSection({
  icon: Icon,
  title,
  children,
}: {
  icon: ComponentType<{className?: string}>;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1 border-t border-border/60 pt-3 first:border-t-0 first:pt-0">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
        <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        {title}
      </h3>
      <div className="flex flex-col divide-y divide-border/60">{children}</div>
    </section>
  );
}

/**
 * One setting per row: label, a short description, then its control. In the
 * narrow sidebar the control never fits beside the label, so wide controls
 * (sliders, segmented pickers) stack under it and only a lone switch stays on
 * the same line. Every row carries a hint so the list keeps an even density.
 */
function SettingRow({
  label,
  hint,
  control,
  compact,
}: {
  label: string;
  hint: string;
  control: ReactNode;
  /** Control is narrow (a switch) — keep it beside the label. */
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex py-2.5',
        compact ? 'items-center justify-between gap-4' : 'flex-col gap-2'
      )}
    >
      <div className="min-w-0">
        <p className="text-sm font-medium leading-5">{label}</p>
        <p className="mt-0.5 text-xs leading-4 text-muted-foreground">{hint}</p>
      </div>
      <div
        className={cn(
          'flex items-center gap-3',
          compact ? 'shrink-0' : 'w-full justify-end'
        )}
      >
        {control}
      </div>
    </div>
  );
}

function ToggleRow({
  label,
  hint,
  checked,
  onCheckedChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <SettingRow
      compact
      label={label}
      hint={hint}
      control={
        <Switch
          checked={checked}
          aria-label={label}
          onCheckedChange={onCheckedChange}
        />
      }
    />
  );
}

/**
 * Slider with the current value echoed after it. Takes an array so the same row
 * serves single-thumb settings and the two-thumb slice range.
 */
function SliderRow({
  label,
  hint,
  display,
  values,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  hint: string;
  display: string;
  values: number[];
  min: number;
  max: number;
  step: number;
  onChange: (values: number[]) => void;
}) {
  return (
    <SettingRow
      label={label}
      hint={hint}
      control={
        <>
          <Slider
            value={values}
            min={min}
            max={max}
            step={step}
            aria-label={label}
            className="flex-1"
            onValueChange={onChange}
          />
          <span className="w-14 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
            {display}
          </span>
        </>
      }
    />
  );
}

/**
 * 지면 그리드 높이 입력. 빈 값 = 자동(클라우드 바닥). 입력 중간 상태("-",
 * "5." 등)를 살리기 위해 로컬 드래프트 문자열을 두고, 파싱 가능한 값만
 * 스토어로 보낸다 — 스토어 값으로 드래프트를 되덮으면 타이핑이 끊긴다.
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
  // 외부에서 자동으로 되돌린 경우(리셋 버튼, 샘플 전환)만 드래프트를 비운다 —
  // 렌더 중 이전 값 비교로 처리해 effect 없이 동기화한다.
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    if (value === null) setDraft('');
  }
  return (
    <SettingRow
      label={label}
      hint={hint}
      control={
        <div className="flex w-full items-center gap-2">
          <Input
            type="number"
            step="any"
            value={draft}
            placeholder={autoLabel}
            aria-label={label}
            className="h-8 flex-1"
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
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 shrink-0"
            disabled={value === null}
            onClick={() => onChange(null)}
          >
            {autoLabel}
          </Button>
        </div>
      }
    />
  );
}

/** Mutually exclusive choices as a segmented control. */
function SegmentedRow<T extends string>({
  label,
  hint,
  value,
  options,
  onChange,
}: {
  label: string;
  hint: string;
  value: T;
  options: ReadonlyArray<{value: T; label: string}>;
  onChange: (value: T) => void;
}) {
  return (
    <SettingRow
      label={label}
      hint={hint}
      control={
        <div
          className="flex w-full items-center gap-1 rounded-md border p-1"
          role="group"
          aria-label={label}
        >
          {options.map(option => (
            <button
              key={option.value}
              type="button"
              aria-pressed={value === option.value}
              className={cn(
                'flex-1 truncate rounded px-2 py-1 text-xs transition-colors',
                value === option.value
                  ? 'bg-primary text-primary-foreground'
                  : 'hover:bg-accent'
              )}
              onClick={() => onChange(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      }
    />
  );
}

interface DisplaySettingsPanelProps {
  /** Point cloud view controls the editor owns (camera, visibility, slice). */
  pointCloud: PointCloudDisplayControls;
  /** "코멘트 보기" 줄. 코멘트는 host 의 이슈 묶음이 있을 때만 있다. */
  showCommentsToggle?: boolean;
}

/**
 * Canvas display preferences shown as a tab in the annotation sidebar — object
 * appearance, 3D view, and CAD dimensions stacked in a single scroll.
 * Subscribes to the editor store directly; point cloud extras arrive via the
 * `pointCloud` prop. The enclosing tab panel owns the scroll.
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

  return (
    <div className="flex flex-col p-3">
      <SettingsSection icon={Palette} title={t('annotate.display.sections.appearance')}>
        <SliderRow
          label={t('annotate.display.opacity')}
          hint={t('annotate.display.opacityHint')}
          display={`${Math.round(objectOpacity * 100)}%`}
          values={[objectOpacity]}
          min={0}
          max={1}
          step={0.05}
          onChange={vals => setObjectOpacity(vals[0] ?? objectOpacity)}
        />
        <ToggleRow
          label={t('annotate.display.outlineOnly')}
          hint={t('annotate.display.outlineOnlyHint')}
          checked={fillMode === 'outline'}
          onCheckedChange={checked => setFillMode(checked ? 'outline' : 'fill')}
        />
        <ToggleRow
          label={t('annotate.display.colorByInstance')}
          hint={t('annotate.display.colorByInstanceHint')}
          checked={colorMode === 'instance'}
          onCheckedChange={checked => setColorMode(checked ? 'instance' : 'class')}
        />
      </SettingsSection>

      <SettingsSection icon={Layers} title={t('annotate.display.sections.overlays')}>
        <ToggleRow
          label={t('annotate.display.labels')}
          hint={t('annotate.display.labelsHint')}
          checked={showLabels}
          onCheckedChange={setShowLabels}
        />
        <SegmentedRow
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
        {showCommentsToggle && (
          <ToggleRow
            label={t('annotate.display.comments')}
            hint={t('annotate.display.commentsHint')}
            checked={showComments}
            onCheckedChange={setShowComments}
          />
        )}
      </SettingsSection>

      <SettingsSection icon={Video} title={t('annotate.display.sections.camera')}>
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
          label={t('annotate.display.continuousRotation')}
          hint={t('annotate.display.continuousRotationHint')}
          checked={pointCloud.continuousRotation ?? true}
          onCheckedChange={checked => pointCloud.onContinuousRotationChange?.(checked)}
        />
        <SegmentedRow
          label={t('annotate.display.orbitPivot')}
          hint={t('annotate.display.orbitPivotHint')}
          value={pointCloud.orbitPivotMode ?? DEFAULT_ORBIT_PIVOT_MODE}
          options={[
            {value: 'origin', label: t('annotate.display.orbitPivotMode.origin')},
            {value: 'center', label: t('annotate.display.orbitPivotMode.center')},
            {value: 'view', label: t('annotate.display.orbitPivotMode.view')},
            {value: 'click', label: t('annotate.display.orbitPivotMode.click')},
          ]}
          onChange={mode => pointCloud.onOrbitPivotModeChange?.(mode)}
        />
        <ToggleRow
          label={t('annotate.display.orthoViews')}
          hint={t('annotate.display.orthoViewsHint')}
          checked={pointCloud.showOrthoViews ?? true}
          onCheckedChange={checked => pointCloud.onShowOrthoViewsChange?.(checked)}
        />
        <SliderRow
          label={t('annotate.display.zoomMinPct')}
          hint={t('annotate.display.zoomMinPctHint')}
          display={`${zoomMinPct}%`}
          values={[zoomMinPct]}
          min={1}
          max={100}
          step={1}
          onChange={vals => setDimensionDisplay({zoomMinPct: vals[0] ?? zoomMinPct})}
        />
        <SliderRow
          label={t('annotate.display.zoomMaxPct')}
          hint={t('annotate.display.zoomMaxPctHint')}
          display={`${zoomMaxPct}%`}
          values={[zoomMaxPct]}
          min={100}
          max={10000}
          step={100}
          onChange={vals => setDimensionDisplay({zoomMaxPct: vals[0] ?? zoomMaxPct})}
        />
      </SettingsSection>

      <SettingsSection icon={Eye} title={t('annotate.display.sections.visibility')}>
        <SegmentedRow
          label={t('annotate.segVisibility.label')}
          hint={t('annotate.segVisibility.hint')}
          value={pointCloud.segVisibilityMode}
          options={[
            {value: 'all', label: t('annotate.segVisibility.all')},
            {
              value: 'hide-labeled',
              label: t('annotate.segVisibility.hideLabeled'),
            },
            {
              value: 'labeled-only',
              label: t('annotate.segVisibility.labeledOnly'),
            },
          ]}
          onChange={pointCloud.onSegVisibilityModeChange}
        />
        <SliderRow
          label={t('annotate.slice.label')}
          hint={t('annotate.slice.hint')}
          display={`${Math.round(pointCloud.sliceRange[0] * 100)}–${Math.round(
            pointCloud.sliceRange[1] * 100
          )}%`}
          values={pointCloud.sliceRange}
          min={0}
          max={1}
          step={0.01}
          onChange={vals => pointCloud.onSliceRangeChange([vals[0] ?? 0, vals[1] ?? 1])}
        />
        <SliderRow
          label={t('annotate.display.gridOpacity')}
          hint={t('annotate.display.gridOpacityHint')}
          display={`${Math.round(gridOpacity * 100)}%`}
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
      </SettingsSection>

      <SettingsSection
        icon={Ruler}
        title={t('annotate.display.sections.dimensionShow')}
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
      </SettingsSection>

      <SettingsSection icon={PenTool} title={t('annotate.display.sections.style')}>
        <SliderRow
          label={t('annotate.display.dimensionLineWidth')}
          hint={t('annotate.display.dimensionLineWidthHint')}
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
          label={t('annotate.display.dimensionTextSize')}
          hint={t('annotate.display.dimensionTextSizeHint')}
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
          label={t('annotate.display.dimensionArrowSize')}
          hint={t('annotate.display.dimensionArrowSizeHint')}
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
        <SegmentedRow
          label={t('annotate.display.dimensionTerminator')}
          hint={t('annotate.display.dimensionTerminatorHint')}
          value={dimensionTerminator}
          options={[
            {value: 'arrow', label: t('annotate.display.terminator.arrow')},
            {value: 'tick', label: t('annotate.display.terminator.tick')},
          ]}
          onChange={v => setDimensionDisplay({dimensionTerminator: v})}
        />
      </SettingsSection>

      <SettingsSection icon={Hash} title={t('annotate.display.sections.format')}>
        <SettingRow
          label={t('annotate.display.dimensionUnit')}
          hint={t('annotate.display.dimensionUnitHint')}
          control={
            <div className="flex w-full items-center gap-2">
              <Input
                value={dimensionUnit}
                maxLength={8}
                placeholder="m"
                aria-label={t('annotate.display.dimensionUnit')}
                className="h-8 flex-1"
                onChange={e =>
                  setDimensionDisplay({dimensionUnit: e.target.value.trim()})
                }
              />
              <Select
                value={
                  (KNOWN_DIMENSION_UNITS as readonly string[]).includes(dimensionUnit)
                    ? dimensionUnit
                    : ''
                }
                onValueChange={v => setDimensionDisplay({dimensionUnit: v})}
              >
                <SelectTrigger
                  className="h-8 w-20 shrink-0"
                  aria-label={t('annotate.display.dimensionUnitPick')}
                >
                  <SelectValue placeholder={t('annotate.display.dimensionUnitPick')} />
                </SelectTrigger>
                <SelectContent>
                  {KNOWN_DIMENSION_UNITS.map(unit => (
                    <SelectItem key={unit} value={unit}>
                      {unit}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          }
        />
        <SliderRow
          label={t('annotate.display.dimensionPrecision')}
          hint={t('annotate.display.dimensionPrecisionHint')}
          display={String(dimensionPrecision)}
          values={[dimensionPrecision]}
          min={0}
          max={6}
          step={1}
          onChange={vals =>
            setDimensionDisplay({
              dimensionPrecision: vals[0] ?? dimensionPrecision,
            })
          }
        />
      </SettingsSection>

      <SettingsSection icon={PenLine} title={t('annotate.display.sections.guides3d')}>
        <ToggleRow
          label={t('annotate.display.showGuides')}
          hint={t('annotate.display.showGuidesHint')}
          checked={showGuides}
          onCheckedChange={v => setDimensionDisplay({showGuides: v})}
        />
        <SliderRow
          label={t('annotate.display.guideLineWidth')}
          hint={t('annotate.display.guideLineWidthHint')}
          display={`${guideLineWidth}px`}
          values={[guideLineWidth]}
          min={1}
          max={8}
          step={0.5}
          onChange={vals =>
            setDimensionDisplay({guideLineWidth: vals[0] ?? guideLineWidth})
          }
        />
      </SettingsSection>

      <SettingsSection icon={Magnet} title={t('annotate.display.sections.snap')}>
        <SettingRow
          label={t('annotate.display.dimensionSnap')}
          hint={t('annotate.display.dimensionSnapHint')}
          control={
            <div
              className="grid w-full grid-cols-5 gap-1"
              role="group"
              aria-label={t('annotate.display.dimensionSnap')}
            >
              {SNAP_SOURCES.map(source => (
                <Button
                  key={source}
                  type="button"
                  variant={dimensionSnap[source] ? 'default' : 'outline'}
                  size="sm"
                  className="h-7 px-1 text-xs"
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
          }
        />
        <ToggleRow
          label={t('annotate.display.snapMarkerAutoColor')}
          hint={t('annotate.display.snapMarkerAutoColorHint')}
          checked={snapMarkerColorMode === 'auto'}
          onCheckedChange={v =>
            setDimensionDisplay({snapMarkerColorMode: v ? 'auto' : 'custom'})
          }
        />
        <SettingRow
          compact
          label={t('annotate.display.snapMarkerColor')}
          hint={t('annotate.display.snapMarkerColorHint')}
          control={
            <input
              type="color"
              value={snapMarkerColor}
              disabled={snapMarkerColorMode === 'auto'}
              aria-label={t('annotate.display.snapMarkerColor')}
              className="h-8 w-10 cursor-pointer rounded border bg-transparent disabled:cursor-not-allowed disabled:opacity-40"
              onChange={e => setDimensionDisplay({snapMarkerColor: e.target.value})}
            />
          }
        />
        <SliderRow
          label={t('annotate.display.snapMarkerScale')}
          hint={t('annotate.display.snapMarkerScaleHint')}
          display={`${snapMarkerScale.toFixed(2)}x`}
          values={[snapMarkerScale]}
          min={0.25}
          max={4}
          step={0.05}
          onChange={vals =>
            setDimensionDisplay({snapMarkerScale: vals[0] ?? snapMarkerScale})
          }
        />
      </SettingsSection>
    </div>
  );
}

export default memo(DisplaySettingsPanel);
