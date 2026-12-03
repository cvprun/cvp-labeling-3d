import {memo, useMemo, useState} from 'react';

import {
  ChevronRight,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Ruler,
  Search,
  Trash2,
  Triangle,
} from 'lucide-react';

import Hint from '@/ui/Hint';
import NumberInput from '@/ui/NumberInput';
import {Button} from '@/ui/button';
import {Input} from '@/ui/input';
import {ANNOTATION_LABEL_MAX} from '@/constants/datasets';
import {useEditorI18n} from '@/i18n/useEditorI18n';
import {dimensionValue, formatAngle, formatLength} from '@/lib/dimension-geometry';
import {cn} from '@/ui/cn';
import type {EditorDimension} from '@/store/annotation-editor';
import type {
  DimensionAxis,
  DimensionGeometry,
  DimensionPlane,
  DimensionUnit,
} from '@/types/dimension';

interface DimensionsPanelProps {
  dimensions: EditorDimension[];
  selectedId: string | null;
  unit: DimensionUnit;
  precision: number;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
  onUpdateGeometry: (id: string, geometry: DimensionGeometry) => void;
  onUpdate: (
    id: string,
    patch: Partial<Pick<EditorDimension, 'label' | 'isLocked' | 'isHidden'>>
  ) => void;
  onDelete: (id: string) => void;
}

const PLANES: DimensionPlane[] = ['xy', 'yz', 'zx'];
const AXES: DimensionAxis[] = ['x', 'y', 'z'];

/** Measurement text for one dimension, honouring the display unit. */
function measureLabel(
  dimension: EditorDimension,
  unit: DimensionUnit,
  precision: number
): string {
  const value = dimensionValue(dimension.kind, dimension.geometry);
  return dimension.kind === 'angle'
    ? formatAngle(value, 1)
    : formatLength(value, unit, precision);
}

/** Parse a numeric field, keeping the previous value when it is mid-edit. */
function parseNumber(raw: string, fallback: number): number {
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function DimensionsPanelImpl({
  dimensions,
  selectedId,
  unit,
  precision,
  onSelect,
  onHover,
  onUpdateGeometry,
  onUpdate,
  onDelete,
}: DimensionsPanelProps) {
  const {t} = useEditorI18n();
  const [query, setQuery] = useState('');
  // Rows whose inline properties are unfolded under them (folded by default,
  // mirroring the objects list — the list stays scannable until opened).
  const [unfoldedIds, setUnfoldedIds] = useState<Set<string>>(new Set());
  const toggleUnfolded = (id: string) =>
    setUnfoldedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return dimensions;
    }
    return dimensions.filter(dimension => {
      const kindName = t(`annotate.dimension.kind.${dimension.kind}`);
      return (
        (dimension.label ?? '').toLowerCase().includes(q) ||
        kindName.toLowerCase().includes(q) ||
        measureLabel(dimension, unit, precision).toLowerCase().includes(q)
      );
    });
  }, [dimensions, query, t, unit, precision]);

  if (dimensions.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 p-6 text-center">
        <Ruler className="h-8 w-8 text-muted-foreground/50" />
        <p className="text-sm text-muted-foreground">{t('annotate.dimension.empty')}</p>
        <p className="text-xs text-muted-foreground/80">
          {t('annotate.dimension.emptyHint')}
        </p>
      </div>
    );
  }

  /** Patch one field of a dimension's geometry. */
  const patchGeometry = (
    dimension: EditorDimension,
    patch: Partial<DimensionGeometry>
  ) => {
    onUpdateGeometry(dimension.id, {...dimension.geometry, ...patch});
  };

  /** Replace a single coordinate of one measured point. */
  const setCoord = (
    dimension: EditorDimension,
    pointIndex: number,
    axisIndex: number,
    raw: string
  ) => {
    const points = dimension.geometry.points.map(
      p => [p[0], p[1], p[2]] as [number, number, number]
    );
    points[pointIndex][axisIndex] = parseNumber(
      raw,
      dimension.geometry.points[pointIndex][axisIndex]
    );
    patchGeometry(dimension, {points});
  };

  // Inline property editor, unfolded under a row via its chevron — the same
  // pattern as the objects list, instead of a fixed editor at the panel foot.
  const renderProperties = (dimension: EditorDimension) => {
    const geometry = dimension.geometry;
    return (
      <div className="flex flex-col gap-2 p-2">
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">
            {t(`annotate.dimension.kind.${dimension.kind}`)}
          </span>
          <span className="font-mono text-xs">
            {measureLabel(dimension, unit, precision)}
          </span>
        </div>

        {/* Measured points */}
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">
            {t('annotate.properties.points')}
          </span>
          {geometry.points.map((point, pointIndex) => (
            <div key={pointIndex} className="flex items-center gap-1">
              <span className="w-4 shrink-0 text-right font-mono text-[10px] text-muted-foreground">
                {pointIndex + 1}
              </span>
              {point.map((value, axisIndex) => (
                <NumberInput
                  key={axisIndex}
                  spinnerSize="sm"
                  wrapperClassName="flex-1 min-w-0"
                  step="0.01"
                  className="h-7 font-mono text-xs"
                  value={value}
                  disabled={dimension.isLocked}
                  onChange={e =>
                    setCoord(dimension, pointIndex, axisIndex, e.target.value)
                  }
                />
              ))}
            </div>
          ))}
        </div>

        {/* Plane */}
        <div className="flex items-center gap-2">
          <span className="w-16 shrink-0 text-xs text-muted-foreground">
            {t('annotate.dimension.plane')}
          </span>
          <div className="flex flex-1 gap-1">
            {PLANES.map(plane => (
              <Button
                key={plane}
                type="button"
                variant={geometry.plane === plane ? 'default' : 'outline'}
                size="sm"
                className="h-7 flex-1 text-xs uppercase"
                disabled={dimension.isLocked}
                onClick={() => patchGeometry(dimension, {plane})}
              >
                {plane}
              </Button>
            ))}
          </div>
        </div>

        {/* Measured axis (axis kind only) */}
        {dimension.kind === 'axis' && (
          <div className="flex items-center gap-2">
            <span className="w-16 shrink-0 text-xs text-muted-foreground">
              {t('annotate.dimension.axis')}
            </span>
            <div className="flex flex-1 gap-1">
              {AXES.map(axis => (
                <Button
                  key={axis}
                  type="button"
                  variant={geometry.axis === axis ? 'default' : 'outline'}
                  size="sm"
                  className="h-7 flex-1 text-xs uppercase"
                  disabled={dimension.isLocked}
                  onClick={() => patchGeometry(dimension, {axis})}
                >
                  {axis}
                </Button>
              ))}
            </div>
          </div>
        )}

        {/* Offset */}
        <div className="flex items-center gap-2">
          <span className="w-16 shrink-0 text-xs text-muted-foreground">
            {t('annotate.dimension.offset')}
          </span>
          <NumberInput
            spinnerSize="sm"
            wrapperClassName="flex-1 min-w-0"
            step="0.05"
            className="h-7 font-mono text-xs"
            value={geometry.offset}
            disabled={dimension.isLocked}
            onChange={e =>
              patchGeometry(dimension, {
                offset: parseNumber(e.target.value, geometry.offset),
              })
            }
          />
        </div>

        {/* Extension gap: how far the lines stay off the measured points
            (angle arms off the vertex). Empty = CAD-convention default. */}
        <div className="flex items-center gap-2">
          <Hint label={t('annotate.dimension.gapHint')}>
            <span className="w-16 shrink-0 text-xs text-muted-foreground">
              {t('annotate.dimension.gap')}
            </span>
          </Hint>
          <NumberInput
            spinnerSize="sm"
            wrapperClassName="flex-1 min-w-0"
            step="0.01"
            min={0}
            className="h-7 font-mono text-xs"
            value={geometry.gap ?? ''}
            placeholder={t('annotate.dimension.gapDefault')}
            disabled={dimension.isLocked}
            onChange={e => {
              const raw = e.target.value;
              if (raw.trim() === '') {
                patchGeometry(dimension, {gap: undefined});
                return;
              }
              const num = Number(raw);
              if (Number.isFinite(num)) {
                patchGeometry(dimension, {gap: Math.max(0, num)});
              }
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 shrink-0 text-xs"
            disabled={dimension.isLocked || geometry.gap === undefined}
            onClick={() => patchGeometry(dimension, {gap: undefined})}
          >
            {t('annotate.dimension.gapDefault')}
          </Button>
        </div>

        {/* Text position: [along, perp] */}
        <div className="flex items-center gap-2">
          <span className="w-16 shrink-0 text-xs text-muted-foreground">
            {t('annotate.dimension.textOffset')}
          </span>
          <NumberInput
            spinnerSize="sm"
            wrapperClassName="flex-1 min-w-0"
            step="0.05"
            className="h-7 font-mono text-xs"
            value={geometry.textOffset?.[0] ?? 0.5}
            disabled={dimension.isLocked}
            onChange={e =>
              patchGeometry(dimension, {
                textOffset: [
                  parseNumber(e.target.value, geometry.textOffset?.[0] ?? 0.5),
                  geometry.textOffset?.[1] ?? 0,
                ],
              })
            }
          />
          <NumberInput
            spinnerSize="sm"
            wrapperClassName="flex-1 min-w-0"
            step="0.05"
            className="h-7 font-mono text-xs"
            value={geometry.textOffset?.[1] ?? 0}
            disabled={dimension.isLocked}
            onChange={e =>
              patchGeometry(dimension, {
                textOffset: [
                  geometry.textOffset?.[0] ?? 0.5,
                  parseNumber(e.target.value, geometry.textOffset?.[1] ?? 0),
                ],
              })
            }
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 shrink-0 text-xs"
            disabled={dimension.isLocked}
            onClick={() => patchGeometry(dimension, {textOffset: undefined})}
          >
            {t('annotate.dimension.resetTextOffset')}
          </Button>
        </div>

        {/* Custom label */}
        <div className="flex items-center gap-2">
          <span className="w-16 shrink-0 text-xs text-muted-foreground">
            {t('annotate.dimension.label')}
          </span>
          <Input
            type="text"
            className="h-7 flex-1 text-xs"
            placeholder={measureLabel(dimension, unit, precision)}
            value={dimension.label ?? ''}
            disabled={dimension.isLocked}
            onChange={e => onUpdate(dimension.id, {label: e.target.value || null})}
            maxLength={ANNOTATION_LABEL_MAX}
          />
        </div>
      </div>
    );
  };

  // One dimension row, styled after the objects list: a bordered card with a
  // chevron that unfolds the property editor right under it.
  const renderRow = (dimension: EditorDimension) => {
    const isSelected = dimension.id === selectedId;
    const unfolded = unfoldedIds.has(dimension.id);
    const KindIcon = dimension.kind === 'angle' ? Triangle : Ruler;
    return (
      <>
        <div
          role="button"
          tabIndex={0}
          aria-pressed={isSelected}
          className={cn(
            'flex cursor-pointer items-center gap-1 rounded border px-1.5 py-1.5 text-xs hover:bg-accent/50',
            isSelected && 'border-primary bg-accent',
            dimension.isHidden && 'opacity-50',
            unfolded && 'rounded-b-none border-b-transparent bg-accent/30'
          )}
          onClick={() => onSelect(dimension.id)}
          onDoubleClick={() => {
            // Double-click selects and unfolds — the fastest route to numeric
            // editing (folding back is chevron-only).
            onSelect(dimension.id);
            if (!unfoldedIds.has(dimension.id)) {
              toggleUnfolded(dimension.id);
            }
          }}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelect(dimension.id);
            }
          }}
          onMouseEnter={() => onHover(dimension.id)}
          onMouseLeave={() => onHover(null)}
        >
          <button
            type="button"
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
            onClick={e => {
              e.stopPropagation();
              toggleUnfolded(dimension.id);
            }}
            onDoubleClick={e => e.stopPropagation()}
            aria-expanded={unfolded}
            aria-label={
              unfolded
                ? t('annotate.objects.hideProperties')
                : t('annotate.objects.showProperties')
            }
            title={
              unfolded
                ? t('annotate.objects.hideProperties')
                : t('annotate.objects.showProperties')
            }
          >
            <ChevronRight
              className={cn(
                'h-3.5 w-3.5 transition-transform duration-150',
                unfolded && 'rotate-90'
              )}
            />
          </button>
          <KindIcon
            className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
            aria-label={t(`annotate.dimension.kind.${dimension.kind}`)}
          />
          <span className="min-w-0 flex-1 truncate">
            {dimension.label ?? t(`annotate.dimension.kind.${dimension.kind}`)}
          </span>
          <span className="shrink-0 rounded bg-muted px-1 font-mono text-[10px] text-muted-foreground">
            {measureLabel(dimension, unit, precision)}
          </span>
          <Hint label={t('annotate.dimension.toggleVisibility')}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-6 w-6 shrink-0"
              aria-label={t('annotate.dimension.toggleVisibility')}
              onClick={e => {
                e.stopPropagation();
                onUpdate(dimension.id, {isHidden: !dimension.isHidden});
              }}
            >
              {dimension.isHidden ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
            </Button>
          </Hint>
          <Hint label={t('annotate.dimension.toggleLock')}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-6 w-6 shrink-0"
              aria-label={t('annotate.dimension.toggleLock')}
              onClick={e => {
                e.stopPropagation();
                onUpdate(dimension.id, {isLocked: !dimension.isLocked});
              }}
            >
              {dimension.isLocked ? (
                <Lock className="h-3.5 w-3.5" />
              ) : (
                <LockOpen className="h-3.5 w-3.5" />
              )}
            </Button>
          </Hint>
          <Hint label={t('annotate.dimension.delete')}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-6 w-6 shrink-0 text-destructive"
              aria-label={t('annotate.dimension.delete')}
              disabled={dimension.isLocked}
              onClick={e => {
                e.stopPropagation();
                onDelete(dimension.id);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </Hint>
        </div>
        {unfolded && (
          <div
            className={cn(
              // The unfolded body continues the row's card, so a selected
              // row's primary border must carry on around it.
              'rounded-b border border-t-0 bg-muted/30',
              isSelected && 'border-primary'
            )}
          >
            {renderProperties(dimension)}
          </div>
        )}
      </>
    );
  };

  // Clicking the panel's empty area (not a row or control) clears the selection.
  const handleBackgroundClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      onSelect(null);
    }
  };

  return (
    <div className="flex h-full flex-col gap-2 p-3" onClick={handleBackgroundClick}>
      <h3 className="text-sm font-semibold">{t('annotate.dimension.title')}</h3>

      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder={t('annotate.dimension.search')}
          className="h-8 pl-8 text-xs"
        />
      </div>

      {filtered.length === 0 ? (
        <p className="py-2 text-xs text-muted-foreground">
          {t('annotate.dimension.noResults')}
        </p>
      ) : (
        <ul className="flex flex-col gap-1" role="list">
          {filtered.map(dimension => (
            <li key={dimension.id}>{renderRow(dimension)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

const DimensionsPanel = memo(DimensionsPanelImpl);
export default DimensionsPanel;
