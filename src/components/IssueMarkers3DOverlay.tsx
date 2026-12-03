import {memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef} from 'react';

import {Check, MessageSquare} from 'lucide-react';

import Hint from '@/ui/Hint';
import {useEditorI18n} from '@/i18n/useEditorI18n';
import {cn} from '@/ui/cn';
import type {Issue} from '@/types/dataset';

import CommentComposer from '@/components/CommentComposer';

/** A pin being placed in the 3D editor, anchored to a world-space point. */
export interface CommentDraft3D {
  x: number;
  y: number;
  z: number;
}

/** One world point projected into main-view pixels (see PointCloudCanvas). */
export interface ProjectedPoint {
  left: number;
  top: number;
  /** False when the point sits behind the camera — the caller hides it. */
  inFront: boolean;
  /** Clip-space w (perspective divide denominator); 1 for orthographic. */
  w?: number;
}

interface IssueMarkers3DOverlayProps {
  issues: Issue[];
  selectedIssueId: string | null;
  draft: CommentDraft3D | null;
  isSubmitting: boolean;
  /** World → main-view pixels. Null while the scene isn't ready. */
  project: (points: readonly [number, number, number][]) => ProjectedPoint[] | null;
  /** Registers a callback fired after every rendered frame; returns unsubscribe. */
  subscribe: (cb: () => void) => () => void;
  onSelectIssue: (id: string) => void;
  onSubmitDraft: (body: string) => void;
  onCancelDraft: () => void;
}

/**
 * HTML pins floating over the point-cloud viewport, anchored to world-space
 * points. A pin moves whenever the camera does, so positions are written
 * straight to the DOM from the render-loop
 * callback rather than through React state (a setState per frame would re-render
 * the whole overlay while orbiting).
 */
function IssueMarkers3DOverlay({
  issues,
  selectedIssueId,
  draft,
  isSubmitting,
  project,
  subscribe,
  onSelectIssue,
  onSubmitDraft,
  onCancelDraft,
}: IssueMarkers3DOverlayProps) {
  const {t} = useEditorI18n();

  // Only issues carrying a world anchor can be pinned; 2D-authored rows (pos_z
  // null) would land at an arbitrary depth. They stay listed in the Issues tab.
  const pinned = useMemo(
    () =>
      issues
        .map((issue, index) => ({issue, number: index + 1}))
        .filter(({issue}) => issue.pos_z !== null),
    [issues]
  );

  const nodesRef = useRef(new Map<string, HTMLElement | null>());
  const draftRef = useRef<HTMLDivElement | null>(null);

  // The camera moved (or the pin set changed): re-project every anchor and write
  // the result to the DOM. One project() call covers the whole overlay.
  const reposition = useCallback(() => {
    const anchors: [number, number, number][] = pinned.map(({issue}) => [
      issue.pos_x,
      issue.pos_y,
      issue.pos_z as number,
    ]);
    if (draft) anchors.push([draft.x, draft.y, draft.z]);
    if (anchors.length === 0) return;

    const projected = project(anchors);
    if (!projected) return;

    const place = (el: HTMLElement | null, p: ProjectedPoint | undefined) => {
      if (!el || !p) return;
      el.style.visibility = p.inFront ? 'visible' : 'hidden';
      el.style.left = `${p.left}px`;
      el.style.top = `${p.top}px`;
    };

    pinned.forEach(({issue}, i) =>
      place(nodesRef.current.get(issue.id) ?? null, projected[i])
    );
    if (draft) place(draftRef.current, projected[pinned.length]);
  }, [pinned, draft, project]);

  // Position freshly mounted pins before paint: subscribe() only fires on
  // rendered frames, and an idle camera renders nothing, so a new pin would
  // otherwise sit at the container's origin until the next orbit.
  useLayoutEffect(reposition, [reposition]);

  useEffect(() => subscribe(reposition), [subscribe, reposition]);

  // Pointer events stay off the container so orbit/zoom/pick still reach the
  // canvas underneath; the pins and composer opt back in. overflow-hidden clips
  // pins whose anchor projects outside the main viewport — without it they
  // bleed over the docked ortho views to the left.
  return (
    <div
      className="absolute inset-0 z-20 overflow-hidden"
      style={{pointerEvents: 'none'}}
      data-testid="issue-markers-3d-overlay"
    >
      {pinned.map(({issue, number}) => {
        const resolved = issue.status === 'resolved';
        const selected = issue.id === selectedIssueId;
        return (
          <Hint key={issue.id} label={t('annotate.issues.markerHint')}>
            <button
              ref={el => {
                nodesRef.current.set(issue.id, el);
              }}
              type="button"
              onClick={e => {
                e.stopPropagation();
                onSelectIssue(issue.id);
              }}
              className={cn(
                'absolute flex h-6 min-w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center gap-0.5 rounded-full border-2 border-white px-1 text-[11px] font-semibold text-white shadow-md transition-transform',
                resolved ? 'bg-emerald-500' : 'bg-amber-500',
                selected && 'z-20 scale-125 ring-2 ring-primary ring-offset-1'
              )}
              style={{pointerEvents: 'auto'}}
            >
              {resolved ? (
                <Check className="h-3 w-3" />
              ) : (
                <MessageSquare className="h-3 w-3" />
              )}
              <span>{number}</span>
            </button>
          </Hint>
        );
      })}

      {draft && (
        <div
          ref={draftRef}
          className="absolute z-30 w-64 -translate-x-1/2 translate-y-2 rounded-lg border bg-popover p-2 text-popover-foreground shadow-lg"
          style={{pointerEvents: 'auto'}}
          onClick={e => e.stopPropagation()}
        >
          <CommentComposer
            key={`${draft.x},${draft.y},${draft.z}`}
            isSubmitting={isSubmitting}
            onSubmit={onSubmitDraft}
            onCancel={onCancelDraft}
          />
        </div>
      )}
    </div>
  );
}

export default memo(IssueMarkers3DOverlay);
