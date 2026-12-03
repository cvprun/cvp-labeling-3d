import {memo, useMemo, useRef, useState} from 'react';

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {restrictToParentElement, restrictToVerticalAxis} from '@dnd-kit/modifiers';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import {CSS} from '@dnd-kit/utilities';
import {
  CheckSquare,
  ChevronRight,
  Combine,
  Eye,
  EyeOff,
  GripVertical,
  Lock,
  Search,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';

import Hint from '@/ui/Hint';
import {Button} from '@/ui/button';
import {Input} from '@/ui/input';
import {GEOMETRY_I18N_KEYS, GEOMETRY_ICONS} from '@/constants/datasetIcons';
import {useEditorI18n} from '@/i18n/useEditorI18n';
import {cn} from '@/ui/cn';
import type {EditorAnnotation} from '@/store/annotation-editor';
import type {ClassDef} from '@/types/dataset';

/**
 * A draggable list item. The grip sits beside the row rather than inside it:
 * the row is itself `role="button"`, and dnd-kit's handle attributes carry
 * their own button role, which would nest one inside the other. Keeping them
 * as siblings also means only the grip starts a drag, so selecting an object
 * never turns into an accidental reorder.
 */
function SortableObjectRow({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
}) {
  const {attributes, listeners, setNodeRef, transform, transition, isDragging} =
    useSortable({id});
  return (
    <li
      ref={setNodeRef}
      style={{transform: CSS.Translate.toString(transform), transition}}
      className={cn(
        // items-start + a fixed-height grip: the children may grow an unfolded
        // properties body below the row, and the grip must stay centered on the
        // row itself rather than on the taller block.
        'flex items-start gap-0.5',
        isDragging && 'relative z-10 opacity-80'
      )}
    >
      <Hint label={label}>
        <button
          type="button"
          className="flex h-[38px] shrink-0 cursor-grab touch-none items-center px-0.5 text-muted-foreground/50 hover:text-foreground"
          data-testid="object-drag-handle"
          aria-label={label}
          {...attributes}
          {...listeners}
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>
      </Hint>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}

/** One point-cloud segmentation instance (a lasso/rect-captured object). */
export interface SegInstanceRow {
  instanceId: number;
  className: string;
  color: string;
  count: number;
}

interface ObjectsPanelProps {
  annotations?: EditorAnnotation[];
  classes?: ClassDef[];
  selectedIds?: string[];
  /** Replace the whole selection — the page wires this to the store. */
  onSelectionChange?: (ids: string[]) => void;
  onSetLock?: (ids: string[], locked: boolean) => void;
  onSetHidden?: (ids: string[], hidden: boolean) => void;
  onDeleteMany?: (ids: string[]) => void;
  /** Inline property editor for one object, unfolded under its row via the
   *  chevron beside the drag handle. Omit to hide the fold controls. */
  renderObjectProperties?: (annotation: EditorAnnotation) => React.ReactNode;
  /** Drag-and-drop reorder. Receives the complete id list in back→front order
   *  (the reverse of how the list reads). Omit to disable dragging. */
  onReorder?: (orderedIds: string[]) => void;
  /** Right-click a row: open the shared object context menu at the cursor. */
  onRowContextMenu?: (id: string, e: React.MouseEvent) => void;
  /** Painted segmentation instances, listed as objects. Undefined hides the
   *  section entirely. */
  segInstances?: SegInstanceRow[];
  /** Instance the segmentation tools currently add to (0 = auto new object). */
  activeSegInstanceId?: number;
  onSelectSegInstance?: (instanceId: number) => void;
  onDeleteSegInstance?: (instanceId: number) => void;
  /** Multi-selected instances (Ctrl/⌘+click accumulates them). */
  selectedSegInstanceIds?: number[];
  /** Ctrl/⌘+click a row: toggle it in/out of the multi-selection. */
  onToggleSegInstanceSelected?: (instanceId: number) => void;
  /** Merge the multi-selected instances into one (enabled at 2+). */
  onMergeSegInstances?: (instanceIds: number[]) => void;
  /** Clear the instance multi-selection and return to auto-new-object mode. */
  onClearSegInstanceSelection?: () => void;
  /** Which list to render. The editor splits the two lists across sub-tabs,
   *  so it mounts the panel twice; `all` (stories, tests) stacks both. */
  section?: 'all' | 'objects' | 'points';
}

function ObjectsPanel({
  annotations = [],
  classes = [],
  selectedIds = [],
  onSelectionChange,
  onSetLock,
  onSetHidden,
  onDeleteMany,
  renderObjectProperties,
  onReorder,
  onRowContextMenu,
  segInstances,
  activeSegInstanceId = 0,
  onSelectSegInstance,
  onDeleteSegInstance,
  selectedSegInstanceIds,
  onToggleSegInstanceSelected,
  onMergeSegInstances,
  onClearSegInstanceSelection,
  section = 'all',
}: ObjectsPanelProps) {
  const {t} = useEditorI18n();
  const showObjects = section !== 'points';
  const showPoints = section !== 'objects';
  const [query, setQuery] = useState('');
  // The point-objects list carries its own search, mirroring the objects list.
  const [segQuery, setSegQuery] = useState('');
  const filteredSegInstances = useMemo(() => {
    const q = segQuery.trim().toLowerCase();
    if (!segInstances || !q) {
      return segInstances ?? [];
    }
    return segInstances.filter(
      inst =>
        inst.className.toLowerCase().includes(q) || `#${inst.instanceId}`.includes(q)
    );
  }, [segInstances, segQuery]);
  // Object ids whose inline properties are unfolded under their row (objects
  // default to folded — the list stays scannable until a row is opened).
  const [unfoldedIds, setUnfoldedIds] = useState<Set<string>>(new Set());
  const togglePropsUnfolded = (id: string) =>
    setUnfoldedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // Anchor for Shift range-select — the last row clicked without Shift.
  const anchorRef = useRef<string | null>(null);

  const classMap = useMemo(
    () => new Map(classes.map(c => [c.id, c] as const)),
    [classes]
  );

  // Classification annotations label the whole sample and have no shape, so
  // they are listed separately as chips rather than mixed into the object list
  // (where ordering and lock/hide would be meaningless).
  const labelAnnotations = useMemo(
    () => annotations.filter(a => a.geometryType === 'classification'),
    [annotations]
  );
  const shapeAnnotations = useMemo(
    () => annotations.filter(a => a.geometryType !== 'classification'),
    [annotations]
  );

  // The list mirrors PowerPoint's Selection Pane: the store's array is
  // back→front (later entries draw on top), so reversing it puts the
  // front-most object at the top of the list.
  const ordered = useMemo(() => [...shapeAnnotations].reverse(), [shapeAnnotations]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ordered;
    return ordered.filter(a => {
      const name = classMap.get(a.classId)?.name ?? '';
      return name.toLowerCase().includes(q) || a.geometryType.toLowerCase().includes(q);
    });
  }, [ordered, query, classMap]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const handleRowClick = (id: string, e: React.MouseEvent) => {
    if (e.shiftKey && anchorRef.current) {
      // Range select across the visible order, from the anchor to this row.
      const ids = filtered.map(a => a.id);
      const from = ids.indexOf(anchorRef.current);
      const to = ids.indexOf(id);
      if (from !== -1 && to !== -1) {
        const [lo, hi] = from < to ? [from, to] : [to, from];
        onSelectionChange?.(ids.slice(lo, hi + 1));
        return;
      }
    }
    if (e.ctrlKey || e.metaKey) {
      // Toggle this row in/out of the current selection.
      const next = selectedSet.has(id)
        ? selectedIds.filter(x => x !== id)
        : [...selectedIds, id];
      onSelectionChange?.(next);
      anchorRef.current = id;
      return;
    }
    onSelectionChange?.([id]);
    anchorRef.current = id;
  };

  const selectedAnns = shapeAnnotations.filter(a => selectedSet.has(a.id));
  const selectedShapeIds = selectedAnns.map(a => a.id);
  const selCount = selectedShapeIds.length;
  // Batch lock/hide flip to the opposite of the majority state.
  const allLocked = selCount > 0 && selectedAnns.every(a => a.isLocked);
  const allHidden = selCount > 0 && selectedAnns.every(a => a.isHidden);

  // Dragging is only coherent when the list reads as a plain top-to-bottom
  // stack: a search filter hides the rows a dropped object would have to be
  // placed relative to.
  const canReorder = !!onReorder && !query.trim();
  const sensors = useSensors(
    useSensor(PointerSensor, {activationConstraint: {distance: 4}}),
    useSensor(KeyboardSensor, {coordinateGetter: sortableKeyboardCoordinates})
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const {active, over} = event;
    if (!over || active.id === over.id) return;
    // The list reads front→back; the store's array is back→front.
    const shown = filtered.map(a => a.id);
    const from = shown.indexOf(String(active.id));
    const to = shown.indexOf(String(over.id));
    if (from === -1 || to === -1) return;
    onReorder?.(arrayMove(shown, from, to).reverse());
  };

  const selectedLabel = labelAnnotations.find(a => selectedSet.has(a.id)) ?? null;

  // Clicking the panel's empty area (not a row or control) clears the selection.
  const handleBackgroundClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) onSelectionChange?.([]);
  };

  // One object row. When the row's chevron is unfolded, the object's property
  // editor renders inline right under it.
  const renderRow = (a: EditorAnnotation) => {
    const cls = classMap.get(a.classId);
    const isSelected = selectedSet.has(a.id);
    const label = cls?.name ?? t(GEOMETRY_I18N_KEYS[a.geometryType]);
    const GeomIcon = GEOMETRY_ICONS[a.geometryType];
    const unfolded = !!renderObjectProperties && unfoldedIds.has(a.id);
    return (
      <>
        <div
          role="button"
          tabIndex={0}
          aria-pressed={isSelected}
          className={cn(
            'flex cursor-pointer items-center gap-1 rounded border px-1.5 py-1.5 text-xs hover:bg-accent/50',
            isSelected && 'border-primary bg-accent',
            a.isHidden && 'opacity-50',
            unfolded && 'rounded-b-none border-b-transparent bg-accent/30'
          )}
          onClick={e => handleRowClick(a.id, e)}
          onContextMenu={e => {
            e.preventDefault();
            onRowContextMenu?.(a.id, e);
          }}
          onDoubleClick={() => {
            // Double-click selects the object and unfolds its properties — the
            // fastest route to numeric editing (folding back is chevron-only).
            onSelectionChange?.([a.id]);
            if (renderObjectProperties && !unfoldedIds.has(a.id)) {
              togglePropsUnfolded(a.id);
            }
          }}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleRowClick(a.id, e as unknown as React.MouseEvent);
            }
          }}
        >
          {renderObjectProperties && (
            <button
              type="button"
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
              onClick={e => {
                e.stopPropagation();
                togglePropsUnfolded(a.id);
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
          )}
          <span
            className="h-3 w-3 shrink-0 rounded"
            style={{backgroundColor: cls?.color ?? '#888'}}
            role="presentation"
          />
          <GeomIcon
            className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
            aria-label={t(GEOMETRY_I18N_KEYS[a.geometryType])}
          />
          <span className="min-w-0 flex-1 truncate">{label}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-6 w-6 shrink-0"
            onClick={e => {
              e.stopPropagation();
              onSetHidden?.([a.id], !a.isHidden);
            }}
            aria-label={
              a.isHidden ? t('annotate.objects.show') : t('annotate.objects.hide')
            }
            title={a.isHidden ? t('annotate.objects.show') : t('annotate.objects.hide')}
          >
            {a.isHidden ? (
              <EyeOff className="h-3.5 w-3.5" />
            ) : (
              <Eye className="h-3.5 w-3.5" />
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-6 w-6 shrink-0"
            onClick={e => {
              e.stopPropagation();
              onSetLock?.([a.id], !a.isLocked);
            }}
            aria-label={
              a.isLocked ? t('annotate.objects.unlock') : t('annotate.objects.lock')
            }
            title={
              a.isLocked ? t('annotate.objects.unlock') : t('annotate.objects.lock')
            }
          >
            {a.isLocked ? (
              <Lock className="h-3.5 w-3.5" />
            ) : (
              <Unlock className="h-3.5 w-3.5" />
            )}
          </Button>
        </div>
        {unfolded && renderObjectProperties && (
          <div
            className={cn(
              // The unfolded body continues the row's card, so a selected row's
              // primary border must carry on around it — otherwise the outline
              // visibly breaks where the row ends and the body begins.
              'rounded-b border border-t-0 bg-muted/30',
              isSelected && 'border-primary'
            )}
          >
            {renderObjectProperties(a)}
          </div>
        )}
      </>
    );
  };

  return (
    <div className="flex h-full flex-col gap-2 p-3" onClick={handleBackgroundClick}>
      {/* Sample-level classification labels. They carry no shape, so they read
          as chips above the object list and expose only select and remove —
          lock, hide and reordering have nothing to act on. */}
      {showObjects && labelAnnotations.length > 0 && (
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold">{t('annotate.objects.labelsTitle')}</h3>
          <ul className="flex flex-wrap gap-1" role="list">
            {labelAnnotations.map(a => {
              const cls = classMap.get(a.classId);
              const isSelected = selectedSet.has(a.id);
              return (
                <li key={a.id}>
                  <span
                    className={cn(
                      'flex items-center gap-1 rounded-full border py-0.5 pl-2 pr-0.5 text-xs',
                      isSelected && 'border-primary bg-accent'
                    )}
                  >
                    <button
                      type="button"
                      className="flex min-w-0 cursor-pointer items-center gap-1.5"
                      aria-pressed={isSelected}
                      onClick={() => onSelectionChange?.([a.id])}
                      onContextMenu={e => {
                        e.preventDefault();
                        onRowContextMenu?.(a.id, e);
                      }}
                    >
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{backgroundColor: cls?.color ?? '#888'}}
                        role="presentation"
                      />
                      <span className="max-w-40 truncate">
                        {cls?.name ?? t(GEOMETRY_I18N_KEYS[a.geometryType])}
                      </span>
                    </button>
                    <Hint label={t('annotate.objects.removeLabel')}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-5 w-5 shrink-0 rounded-full text-muted-foreground hover:text-destructive"
                        onClick={() => onDeleteMany?.([a.id])}
                        aria-label={t('annotate.objects.removeLabel')}
                      >
                        <X className="h-3 w-3" />
                      </Button>
                    </Hint>
                  </span>
                </li>
              );
            })}
          </ul>
          {selectedLabel && renderObjectProperties && (
            <div className="rounded border bg-muted/30">
              {renderObjectProperties(selectedLabel)}
            </div>
          )}
        </div>
      )}

      {showObjects && (
        <>
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">{t('annotate.objects.title')}</h3>
            {shapeAnnotations.length > 0 && (
              <Hint label={t('annotate.objects.selectAll')}>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                  onClick={() => onSelectionChange?.(ordered.map(a => a.id))}
                >
                  <CheckSquare className="h-3 w-3" />
                  {t('annotate.objects.selectAll')}
                </button>
              </Hint>
            )}
          </div>

          {shapeAnnotations.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t('annotate.objects.empty')}
            </p>
          ) : (
            <>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder={t('annotate.objects.search')}
                  className="h-8 pl-8 text-xs"
                />
              </div>

              {/* Always-on selection summary; its actions enable once at least one
              object is selected. */}
              <div className="flex items-center gap-1 rounded border bg-accent/40 px-2 py-1">
                <span className="flex-1 text-[11px] font-medium">
                  {t('annotate.objects.selectedCount', {count: selCount})}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  disabled={selCount === 0}
                  onClick={() => onSetHidden?.(selectedShapeIds, !allHidden)}
                  aria-label={
                    allHidden
                      ? t('annotate.objects.showSelected')
                      : t('annotate.objects.hideSelected')
                  }
                  title={
                    allHidden
                      ? t('annotate.objects.showSelected')
                      : t('annotate.objects.hideSelected')
                  }
                >
                  {allHidden ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  disabled={selCount === 0}
                  onClick={() => onSetLock?.(selectedShapeIds, !allLocked)}
                  aria-label={
                    allLocked
                      ? t('annotate.objects.unlockSelected')
                      : t('annotate.objects.lockSelected')
                  }
                  title={
                    allLocked
                      ? t('annotate.objects.unlockSelected')
                      : t('annotate.objects.lockSelected')
                  }
                >
                  {allLocked ? (
                    <Lock className="h-3.5 w-3.5" />
                  ) : (
                    <Unlock className="h-3.5 w-3.5" />
                  )}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 text-destructive"
                  disabled={selCount === 0}
                  onClick={() => onDeleteMany?.(selectedShapeIds)}
                  aria-label={t('annotate.objects.deleteSelected')}
                  title={t('annotate.objects.deleteSelected')}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  disabled={selCount === 0}
                  onClick={() => onSelectionChange?.([])}
                  aria-label={t('annotate.objects.clearSelection')}
                  title={t('annotate.objects.clearSelection')}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>

              {filtered.length === 0 ? (
                <p className="py-2 text-xs text-muted-foreground">
                  {t('annotate.objects.noResults')}
                </p>
              ) : canReorder ? (
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  modifiers={[restrictToVerticalAxis, restrictToParentElement]}
                  onDragEnd={handleDragEnd}
                >
                  <SortableContext
                    items={filtered.map(a => a.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    <ul className="flex flex-col gap-1" role="list">
                      {filtered.map(a => (
                        <SortableObjectRow
                          key={a.id}
                          id={a.id}
                          label={t('annotate.arrange.drag')}
                        >
                          {renderRow(a)}
                        </SortableObjectRow>
                      ))}
                    </ul>
                  </SortableContext>
                </DndContext>
              ) : (
                <ul className="flex flex-col gap-1" role="list">
                  {filtered.map(a => (
                    <li key={a.id}>{renderRow(a)}</li>
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      )}

      {/* Point-cloud segmentation instances: lasso/rect captures listed as
          objects. Click adds subsequent paints to that object; click again to
          return to auto-new-object mode. The header's "new object" button pins
          an explicit fresh id so several strokes merge into one object. */}
      {segInstances && showPoints && (
        <div className={cn('flex flex-col gap-1', showObjects && 'border-t pt-2')}>
          <div className="flex items-center justify-between gap-1">
            <h3 className="text-sm font-semibold">
              {t('annotate.segInstance.objectsTitle')}
            </h3>
            {onSelectSegInstance &&
              (() => {
                const maxId = Math.max(0, ...segInstances.map(i => i.instanceId));
                const pinned = activeSegInstanceId > maxId ? activeSegInstanceId : 0;
                return (
                  <Hint label={t('annotate.segInstance.hint')}>
                    <Button
                      type="button"
                      variant={pinned ? 'default' : 'outline'}
                      size="sm"
                      className="h-6 px-2 text-xs"
                      aria-pressed={pinned > 0}
                      onClick={() => onSelectSegInstance(pinned ? pinned : maxId + 1)}
                    >
                      {pinned
                        ? t('annotate.segInstance.pinned', {id: pinned})
                        : t('annotate.segInstance.new')}
                    </Button>
                  </Hint>
                );
              })()}
          </div>
          {segInstances.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t('annotate.segInstance.objectsEmpty')}
            </p>
          ) : (
            <>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={segQuery}
                  onChange={e => setSegQuery(e.target.value)}
                  placeholder={t('annotate.segInstance.search')}
                  className="h-8 pl-8 text-xs"
                />
              </div>

              {/* Always-on selection summary, mirroring the objects list; its
                  actions enable once instances are multi-selected. */}
              {onToggleSegInstanceSelected && (
                <div className="flex items-center gap-1 rounded border bg-accent/40 px-2 py-1">
                  <span className="flex-1 text-[11px] font-medium">
                    {t('annotate.objects.selectedCount', {
                      count: selectedSegInstanceIds?.length ?? 0,
                    })}
                  </span>
                  {onMergeSegInstances &&
                    (selectedSegInstanceIds?.length ?? 0) >= 2 && (
                      <Hint label={t('annotate.segInstance.mergeTitle')}>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 px-2 text-xs"
                          onClick={() => onMergeSegInstances(selectedSegInstanceIds!)}
                        >
                          <Combine className="h-3 w-3" />
                          {t('annotate.segInstance.merge')}
                        </Button>
                      </Hint>
                    )}
                  {onClearSegInstanceSelection && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6"
                      disabled={(selectedSegInstanceIds?.length ?? 0) === 0}
                      onClick={onClearSegInstanceSelection}
                      aria-label={t('annotate.objects.clearSelection')}
                      title={t('annotate.objects.clearSelection')}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              )}

              {filteredSegInstances.length === 0 ? (
                <p className="py-2 text-xs text-muted-foreground">
                  {t('annotate.segInstance.noResults')}
                </p>
              ) : (
                <ul className="flex flex-col gap-1" role="list">
                  {filteredSegInstances.map(inst => {
                    const isActive = inst.instanceId === activeSegInstanceId;
                    const isMultiSelected =
                      selectedSegInstanceIds?.includes(inst.instanceId) ?? false;
                    return (
                      <li key={inst.instanceId}>
                        <div
                          role="button"
                          tabIndex={0}
                          aria-pressed={isActive || isMultiSelected}
                          className={cn(
                            'flex cursor-pointer items-center gap-1 rounded border px-2 py-1.5 text-xs hover:bg-accent/50',
                            (isActive || isMultiSelected) && 'border-primary bg-accent'
                          )}
                          onClick={e => {
                            // Ctrl/⌘+click grows a multi-selection (for merge);
                            // a plain click keeps the single-select toggle.
                            if (e.ctrlKey || e.metaKey) {
                              onToggleSegInstanceSelected?.(inst.instanceId);
                            } else {
                              onSelectSegInstance?.(inst.instanceId);
                            }
                          }}
                          onKeyDown={e => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              if (e.ctrlKey || e.metaKey) {
                                onToggleSegInstanceSelected?.(inst.instanceId);
                              } else {
                                onSelectSegInstance?.(inst.instanceId);
                              }
                            }
                          }}
                        >
                          <span
                            className="h-3 w-3 shrink-0 rounded"
                            style={{backgroundColor: inst.color}}
                            role="presentation"
                          />
                          <span className="shrink-0 font-mono">#{inst.instanceId}</span>
                          <span className="min-w-0 flex-1 truncate">
                            {inst.className}
                          </span>
                          <span className="shrink-0 rounded bg-muted px-1 font-mono text-[10px] text-muted-foreground">
                            {t('annotate.stats.points', {
                              value: inst.count.toLocaleString(),
                            })}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 shrink-0 text-destructive"
                            onClick={e => {
                              e.stopPropagation();
                              onDeleteSegInstance?.(inst.instanceId);
                            }}
                            aria-label={t('annotate.segInstance.clear')}
                            title={t('annotate.segInstance.clear')}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
          {onToggleSegInstanceSelected && segInstances.length >= 2 && (
            <p className="text-[10px] text-muted-foreground">
              {t('annotate.segInstance.selectHint')}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export default memo(ObjectsPanel);
