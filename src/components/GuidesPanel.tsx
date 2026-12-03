import {memo, useMemo, useState} from 'react';

import {
  ChevronRight,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Minus,
  PenLine,
  Search,
  Trash2,
} from 'lucide-react';

import Hint from '@/ui/Hint';
import NumberInput from '@/ui/NumberInput';
import {Button} from '@/ui/button';
import {Input} from '@/ui/input';
import {ANNOTATION_LABEL_MAX} from '@/constants/datasets';
import {useEditorI18n} from '@/i18n/useEditorI18n';
import {cn} from '@/ui/cn';
import type {EditorGuide} from '@/store/annotation-editor';
import type {GuideAxis, GuideGeometry} from '@/types/guide';

interface GuidesPanelProps {
  guides: EditorGuide[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
  onUpdateGeometry: (id: string, geometry: GuideGeometry) => void;
  onUpdate: (
    id: string,
    patch: Partial<Pick<EditorGuide, 'label' | 'isLocked' | 'isHidden'>>
  ) => void;
  onDelete: (id: string) => void;
}

const AXES: GuideAxis[] = ['x', 'y', 'z'];

type Translate = ReturnType<typeof useEditorI18n>['t'];

/** Default label for a guide with no custom name: kind (+ axis). */
function defaultLabel(guide: EditorGuide, t: Translate): string {
  if (guide.kind === 'axis') {
    return `${(guide.geometry.axis ?? 'x').toUpperCase()} · ${t('annotate.guide.kind.axis')}`;
  }
  return t('annotate.guide.kind.segment');
}

/** Length of a segment guide (world units); null for axis guides. */
function segmentLength(guide: EditorGuide): number | null {
  if (guide.kind !== 'segment') {
    return null;
  }
  const [a, b] = guide.geometry.points;
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
}

/** Parse a numeric field, keeping the previous value when it is mid-edit. */
function parseNumber(raw: string, fallback: number): number {
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function GuidesPanelImpl({
  guides,
  selectedId,
  onSelect,
  onHover,
  onUpdateGeometry,
  onUpdate,
  onDelete,
}: GuidesPanelProps) {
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
      return guides;
    }
    return guides.filter(guide => {
      return (
        (guide.label ?? '').toLowerCase().includes(q) ||
        defaultLabel(guide, t).toLowerCase().includes(q)
      );
    });
  }, [guides, query, t]);

  if (guides.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 p-6 text-center">
        <PenLine className="h-8 w-8 text-muted-foreground/50" />
        <p className="text-sm text-muted-foreground">{t('annotate.guide.empty')}</p>
        <p className="text-xs text-muted-foreground/80">
          {t('annotate.guide.emptyHint')}
        </p>
      </div>
    );
  }

  /** Patch one field of a guide's geometry. */
  const patchGeometry = (guide: EditorGuide, patch: Partial<GuideGeometry>) => {
    onUpdateGeometry(guide.id, {...guide.geometry, ...patch});
  };

  /** Replace a single coordinate of one point. */
  const setCoord = (
    guide: EditorGuide,
    pointIndex: number,
    axisIndex: number,
    raw: string
  ) => {
    const points = guide.geometry.points.map(
      p => [p[0], p[1], p[2]] as [number, number, number]
    );
    points[pointIndex][axisIndex] = parseNumber(
      raw,
      guide.geometry.points[pointIndex][axisIndex]
    );
    patchGeometry(guide, {points});
  };

  // Inline property editor, unfolded under a row via its chevron — the same
  // pattern as the objects list, instead of a fixed editor at the panel foot.
  const renderProperties = (guide: EditorGuide) => {
    const geometry = guide.geometry;
    const length = segmentLength(guide);
    return (
      <div className="flex flex-col gap-2 p-2">
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">
            {t(`annotate.guide.kind.${guide.kind}`)}
          </span>
          {length !== null && (
            <span className="font-mono text-xs">{length.toFixed(3)}</span>
          )}
        </div>

        {/* Points */}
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
                  disabled={guide.isLocked}
                  onChange={e => setCoord(guide, pointIndex, axisIndex, e.target.value)}
                />
              ))}
            </div>
          ))}
        </div>

        {/* Axis (axis kind only) */}
        {guide.kind === 'axis' && (
          <div className="flex items-center gap-2">
            <span className="w-16 shrink-0 text-xs text-muted-foreground">
              {t('annotate.guide.axis')}
            </span>
            <div className="flex flex-1 gap-1">
              {AXES.map(axis => (
                <Button
                  key={axis}
                  type="button"
                  variant={geometry.axis === axis ? 'default' : 'outline'}
                  size="sm"
                  className="h-7 flex-1 text-xs uppercase"
                  disabled={guide.isLocked}
                  onClick={() => patchGeometry(guide, {axis})}
                >
                  {axis}
                </Button>
              ))}
            </div>
          </div>
        )}

        {/* Infinite extension (segment kind only) */}
        {guide.kind === 'segment' && (
          <div className="flex items-center gap-2">
            <span className="w-16 shrink-0 text-xs text-muted-foreground">
              {t('annotate.guide.infinite')}
            </span>
            <Button
              type="button"
              variant={geometry.infinite ? 'default' : 'outline'}
              size="sm"
              className="h-7 flex-1 text-xs"
              disabled={guide.isLocked}
              onClick={() => patchGeometry(guide, {infinite: !geometry.infinite})}
            >
              {geometry.infinite
                ? t('annotate.guide.infiniteOn')
                : t('annotate.guide.infiniteOff')}
            </Button>
          </div>
        )}

        {/* Custom label */}
        <div className="flex items-center gap-2">
          <span className="w-16 shrink-0 text-xs text-muted-foreground">
            {t('annotate.guide.label')}
          </span>
          <Input
            type="text"
            className="h-7 flex-1 text-xs"
            placeholder={defaultLabel(guide, t)}
            value={guide.label ?? ''}
            disabled={guide.isLocked}
            onChange={e => onUpdate(guide.id, {label: e.target.value || null})}
            maxLength={ANNOTATION_LABEL_MAX}
          />
        </div>
      </div>
    );
  };

  // One guide row, styled after the objects list: a bordered card with a
  // chevron that unfolds the property editor right under it.
  const renderRow = (guide: EditorGuide) => {
    const isSelected = guide.id === selectedId;
    const unfolded = unfoldedIds.has(guide.id);
    const KindIcon = guide.kind === 'axis' ? Minus : PenLine;
    const length = segmentLength(guide);
    return (
      <>
        <div
          role="button"
          tabIndex={0}
          aria-pressed={isSelected}
          className={cn(
            'flex cursor-pointer items-center gap-1 rounded border px-1.5 py-1.5 text-xs hover:bg-accent/50',
            isSelected && 'border-primary bg-accent',
            guide.isHidden && 'opacity-50',
            unfolded && 'rounded-b-none border-b-transparent bg-accent/30'
          )}
          onClick={() => onSelect(guide.id)}
          onDoubleClick={() => {
            // Double-click selects and unfolds — the fastest route to numeric
            // editing (folding back is chevron-only).
            onSelect(guide.id);
            if (!unfoldedIds.has(guide.id)) {
              toggleUnfolded(guide.id);
            }
          }}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelect(guide.id);
            }
          }}
          onMouseEnter={() => onHover(guide.id)}
          onMouseLeave={() => onHover(null)}
        >
          <button
            type="button"
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
            onClick={e => {
              e.stopPropagation();
              toggleUnfolded(guide.id);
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
            aria-label={t(`annotate.guide.kind.${guide.kind}`)}
          />
          <span className="min-w-0 flex-1 truncate">
            {guide.label ?? defaultLabel(guide, t)}
          </span>
          {length !== null && (
            <span className="shrink-0 rounded bg-muted px-1 font-mono text-[10px] text-muted-foreground">
              {length.toFixed(3)}
            </span>
          )}
          <Hint label={t('annotate.guide.toggleVisibility')}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-6 w-6 shrink-0"
              aria-label={t('annotate.guide.toggleVisibility')}
              onClick={e => {
                e.stopPropagation();
                onUpdate(guide.id, {isHidden: !guide.isHidden});
              }}
            >
              {guide.isHidden ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
            </Button>
          </Hint>
          <Hint label={t('annotate.guide.toggleLock')}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-6 w-6 shrink-0"
              aria-label={t('annotate.guide.toggleLock')}
              onClick={e => {
                e.stopPropagation();
                onUpdate(guide.id, {isLocked: !guide.isLocked});
              }}
            >
              {guide.isLocked ? (
                <Lock className="h-3.5 w-3.5" />
              ) : (
                <LockOpen className="h-3.5 w-3.5" />
              )}
            </Button>
          </Hint>
          <Hint label={t('annotate.guide.delete')}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-6 w-6 shrink-0 text-destructive"
              aria-label={t('annotate.guide.delete')}
              disabled={guide.isLocked}
              onClick={e => {
                e.stopPropagation();
                onDelete(guide.id);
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
            {renderProperties(guide)}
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
      <h3 className="text-sm font-semibold">{t('annotate.guide.title')}</h3>

      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder={t('annotate.guide.search')}
          className="h-8 pl-8 text-xs"
        />
      </div>

      {filtered.length === 0 ? (
        <p className="py-2 text-xs text-muted-foreground">
          {t('annotate.guide.noResults')}
        </p>
      ) : (
        <ul className="flex flex-col gap-1" role="list">
          {filtered.map(guide => (
            <li key={guide.id}>{renderRow(guide)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

const GuidesPanel = memo(GuidesPanelImpl);
export default GuidesPanel;
