import {memo, useCallback, useEffect, useRef, useState} from 'react';

import {Box, Hand, Maximize, Search, Square} from 'lucide-react';

import Hint from '@/ui/Hint';
import {useEditorI18n} from '@/i18n/useEditorI18n';
import {AXIS_COLORS} from '@/lib/transform-gizmo-style';
import {cn} from '@/ui/cn';

/** One of the six signed world axes drawn as a ball in the navigation gizmo. */
interface AxisDef {
  /** Letter shown on the positive ball (X/Y/Z). */
  label: string;
  /** Ball / stem color. */
  color: string;
  /** World-space direction the ball represents. */
  dir: [number, number, number];
  /** +1 = positive axis (filled, lettered), -1 = negative (hollow ring). */
  sign: 1 | -1;
}

// Blender-style axis colors: X red, Y green, Z blue — shared with the cuboid
// transform gizmo so both overlays read as one system. Positive axes come first
// in each pair; the projection order below must match `project`'s input order.
const AXES: AxisDef[] = [
  {label: 'X', color: AXIS_COLORS.x, dir: [1, 0, 0], sign: 1},
  {label: 'X', color: AXIS_COLORS.x, dir: [-1, 0, 0], sign: -1},
  {label: 'Y', color: AXIS_COLORS.y, dir: [0, 1, 0], sign: 1},
  {label: 'Y', color: AXIS_COLORS.y, dir: [0, -1, 0], sign: -1},
  {label: 'Z', color: AXIS_COLORS.z, dir: [0, 0, 1], sign: 1},
  {label: 'Z', color: AXIS_COLORS.z, dir: [0, 0, -1], sign: -1},
];

const DIRS = AXES.map(a => a.dir);

// SVG geometry (viewBox is 0..100). Balls orbit the center at radius RC.
const CENTER = 50;
const RC = 32;
const BALL_R = 11;
const BALL_R_HOVER = 12.5;
const DRAG_THRESHOLD = 3;

/** A projected axis ball in screen (SVG) space. */
interface Projected {
  x: number;
  y: number;
  /** View-space depth: +1 faces the viewer, -1 points away. */
  depth: number;
}

/** Main-view camera projection, mirroring Blender's perspective / ortho toggle. */
export type ProjectionMode = 'perspective' | 'orthographic';

export interface ViewportGizmoProps {
  /**
   * Project the six world axes (in `DIRS` order) into the camera's view space.
   * Returns null while the scene is not ready. Called on every camera change.
   */
  project: (dirs: [number, number, number][]) => Projected[] | null;
  /** Register for camera changes; returns an unsubscribe. */
  subscribe: (cb: () => void) => () => void;
  /** Snap the camera to look down the clicked world axis. */
  onAxis: (dir: [number, number, number]) => void;
  /** An orbit drag began: snapshot the camera so `onOrbit` can re-derive it. */
  onOrbitStart: () => void;
  /**
   * Orbit by the TOTAL pixel delta since the drag began (same feel as dragging
   * in the viewport). Anchored to the press point so dragging back restores
   * the starting view.
   */
  onOrbit: (dx: number, dy: number) => void;
  /** The orbit drag ended (pointer up or cancel). */
  onOrbitEnd: () => void;
  /** Dolly the camera; factor < 1 zooms in, > 1 zooms out. */
  onDolly: (factor: number) => void;
  /** Pan the camera + target by a pixel delta. */
  onPan: (dx: number, dy: number) => void;
  /** Re-frame the cloud (fit to view). */
  onFit: () => void;
  /** Active main-view projection. */
  projection: ProjectionMode;
  /** Switch the main view between perspective and orthographic. */
  onProjectionChange: (mode: ProjectionMode) => void;
  className?: string;
}

/**
 * Blender-style viewport navigation overlay for the 3D point-cloud editor:
 * an XYZ axis gizmo (drag to orbit, click a ball to align the view down that
 * axis) plus drag-to-zoom, drag-to-pan and fit-to-view buttons. All camera
 * math lives in the parent canvas; this component only turns pointer gestures
 * into the callbacks above and redraws the balls when the camera moves.
 */
function ViewportGizmoInner({
  project,
  subscribe,
  onAxis,
  onOrbitStart,
  onOrbit,
  onOrbitEnd,
  onDolly,
  onPan,
  onFit,
  projection,
  onProjectionChange,
  className,
}: ViewportGizmoProps) {
  const {t} = useEditorI18n();
  // Bumped on every camera change so the balls re-project. The projection is a
  // cheap read of the live camera, recomputed during render.
  const [, force] = useState(0);
  useEffect(() => subscribe(() => force(v => v + 1)), [subscribe]);

  const projected = project(DIRS);
  const [hover, setHover] = useState<number | null>(null);

  // Orbit / click-align gesture state for the axis gizmo.
  const dragRef = useRef<{
    startX: number;
    startY: number;
    moved: boolean;
    hit: number | null;
  } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  // Convert a client point to SVG viewBox coordinates (0..100).
  const toSvg = useCallback((clientX: number, clientY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * 100,
      y: ((clientY - rect.top) / rect.height) * 100,
    };
  }, []);

  // Front-most ball under the pointer, or null. Positive balls are slightly
  // larger targets since they carry the letter.
  const hitTest = useCallback(
    (clientX: number, clientY: number): number | null => {
      // Re-project against the live camera so the hit test uses the freshest
      // orientation (never a stale render snapshot).
      const pts = project(DIRS);
      const p = toSvg(clientX, clientY);
      if (!pts || !p) return null;
      let best: number | null = null;
      let bestDepth = -Infinity;
      for (let i = 0; i < pts.length; i++) {
        const sx = CENTER + pts[i].x * RC;
        const sy = CENTER - pts[i].y * RC;
        const r = AXES[i].sign === 1 ? BALL_R + 1 : BALL_R;
        if (Math.hypot(p.x - sx, p.y - sy) <= r && pts[i].depth > bestDepth) {
          best = i;
          bestDepth = pts[i].depth;
        }
      }
      return best;
    },
    [project, toSvg]
  );

  const onGizmoPointerDown = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        hit: hitTest(e.clientX, e.clientY),
      };
      onOrbitStart();
    },
    [hitTest, onOrbitStart]
  );

  const onGizmoPointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const d = dragRef.current;
      if (!d) {
        setHover(hitTest(e.clientX, e.clientY));
        return;
      }
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      if (!d.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
        d.moved = true;
      }
      if (d.moved) onOrbit(dx, dy);
    },
    [hitTest, onOrbit]
  );

  const onGizmoPointerUp = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const d = dragRef.current;
      dragRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (d) onOrbitEnd();
      // A click without a drag on a ball aligns the view to that axis.
      if (d && !d.moved && d.hit !== null) onAxis(AXES[d.hit].dir);
    },
    [onAxis, onOrbitEnd]
  );

  // Order balls back-to-front so nearer axes draw on top.
  const order = projected
    ? projected.map((_, i) => i).sort((a, b) => projected[a].depth - projected[b].depth)
    : [];

  const axisTip = (i: number) =>
    t(
      AXES[i].sign === 1
        ? 'annotate.gizmo.axisPositive'
        : 'annotate.gizmo.axisNegative',
      {
        axis: AXES[i].label,
      }
    );

  return (
    <div
      className={cn('flex select-none flex-col items-end gap-1.5', className)}
      // Keep viewport shortcuts working while pointing at the gizmo.
      onContextMenu={e => e.preventDefault()}
    >
      <svg
        ref={svgRef}
        viewBox="0 0 100 100"
        role="group"
        aria-label={t('annotate.gizmo.label')}
        className="h-[76px] w-[76px] cursor-grab touch-none active:cursor-grabbing"
        style={{filter: 'drop-shadow(0 1px 1.5px rgba(0,0,0,0.55))'}}
        onPointerDown={onGizmoPointerDown}
        onPointerMove={onGizmoPointerMove}
        onPointerUp={onGizmoPointerUp}
        onPointerCancel={onGizmoPointerUp}
        onPointerLeave={() => !dragRef.current && setHover(null)}
      >
        {/* Hover tooltip for the cube body; the axis balls carry their own. */}
        <title>{t('annotate.gizmo.orbit')}</title>
        {order.map(i => {
          const p = projected![i];
          const sx = CENTER + p.x * RC;
          const sy = CENTER - p.y * RC;
          const {color, sign, label} = AXES[i];
          const isHover = hover === i;
          // Fade balls that point away from the viewer.
          const t01 = (p.depth + 1) / 2;
          const opacity = 0.35 + 0.65 * t01;
          const r = isHover ? BALL_R_HOVER : BALL_R;
          if (sign === 1) {
            return (
              <g key={i} opacity={opacity}>
                <title>{axisTip(i)}</title>
                <line
                  x1={CENTER}
                  y1={CENTER}
                  x2={sx}
                  y2={sy}
                  stroke={color}
                  strokeWidth={3.2}
                  strokeLinecap="round"
                />
                <circle cx={sx} cy={sy} r={r} fill={color} />
                <text
                  x={sx}
                  y={sy}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={12}
                  fontWeight={700}
                  fill="#fff"
                >
                  {label}
                </text>
              </g>
            );
          }
          return (
            <g key={i} opacity={opacity}>
              <title>{axisTip(i)}</title>
              <circle
                cx={sx}
                cy={sy}
                r={r}
                fill={color}
                fillOpacity={isHover ? 1 : 0.2}
                stroke={color}
                strokeWidth={2.4}
              />
              {isHover && (
                <text
                  x={sx}
                  y={sy}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={12}
                  fontWeight={700}
                  fill="#fff"
                >
                  {label}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      <div className="flex flex-col gap-1 rounded-md border border-border/60 bg-background/80 p-1 shadow-sm backdrop-blur">
        <div
          role="group"
          aria-label={t('annotate.gizmo.projection')}
          className="flex flex-col gap-0.5"
        >
          <ProjectionButton
            label={t('annotate.gizmo.perspective')}
            active={projection === 'perspective'}
            onClick={() => onProjectionChange('perspective')}
          >
            <Box className="h-4 w-4" />
          </ProjectionButton>
          <ProjectionButton
            label={t('annotate.gizmo.orthographic')}
            active={projection === 'orthographic'}
            onClick={() => onProjectionChange('orthographic')}
          >
            <Square className="h-4 w-4" />
          </ProjectionButton>
        </div>
        <div className="mx-0.5 h-px bg-border/60" />
        <DragButton
          label={t('annotate.gizmo.zoom')}
          cursor="ns-resize"
          onDrag={(_dx, dy) => onDolly(Math.pow(1.011, dy))}
          onWheel={e => onDolly(e.deltaY > 0 ? 1.1 : 1 / 1.1)}
        >
          <Search className="h-4 w-4" />
        </DragButton>
        <DragButton
          label={t('annotate.gizmo.pan')}
          cursor="grabbing"
          onDrag={(dx, dy) => onPan(dx, dy)}
        >
          <Hand className="h-4 w-4" />
        </DragButton>
        <Hint label={t('annotate.gizmo.fit')}>
          <button
            type="button"
            aria-label={t('annotate.gizmo.fit')}
            onClick={onFit}
            className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <Maximize className="h-4 w-4" />
          </button>
        </Hint>
      </div>
    </div>
  );
}

interface ProjectionButtonProps {
  label: string;
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}

/** One half of the perspective / orthographic toggle (radio semantics). */
function ProjectionButton({label, active, onClick, children}: ProjectionButtonProps) {
  return (
    <Hint label={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        onClick={onClick}
        className={cn(
          'flex h-7 w-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
          active &&
            'bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground'
        )}
      >
        {children}
      </button>
    </Hint>
  );
}

interface DragButtonProps {
  label: string;
  cursor: string;
  onDrag: (dx: number, dy: number) => void;
  onWheel?: (e: React.WheelEvent) => void;
  children: React.ReactNode;
}

/**
 * A Blender-style press-and-drag control: pointer-down captures the pointer and
 * each move reports the pixel delta since the last event (zoom / pan). A plain
 * click (no drag) does nothing, matching Blender's zoom / hand tools.
 */
function DragButton({label, cursor, onDrag, onWheel, children}: DragButtonProps) {
  const last = useRef<{x: number; y: number} | null>(null);
  const [active, setActive] = useState(false);
  return (
    <Hint label={label}>
      <button
        type="button"
        aria-label={label}
        className={cn(
          'flex h-7 w-7 touch-none items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
          active && 'bg-accent text-foreground'
        )}
        style={active ? {cursor} : undefined}
        onWheel={onWheel}
        onPointerDown={e => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          last.current = {x: e.clientX, y: e.clientY};
          setActive(true);
        }}
        onPointerMove={e => {
          if (!last.current) return;
          const dx = e.clientX - last.current.x;
          const dy = e.clientY - last.current.y;
          last.current = {x: e.clientX, y: e.clientY};
          if (dx !== 0 || dy !== 0) onDrag(dx, dy);
        }}
        onPointerUp={e => {
          last.current = null;
          setActive(false);
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
        onPointerCancel={() => {
          last.current = null;
          setActive(false);
        }}
      >
        {children}
      </button>
    </Hint>
  );
}

const ViewportGizmo = memo(ViewportGizmoInner);
export default ViewportGizmo;
