import {memo, useCallback, useEffect, useLayoutEffect, useRef} from 'react';

import type {OrbitLockAxis} from '@/lib/orbit-drag';
import {AXIS_COLORS} from '@/lib/transform-gizmo-style';

/**
 * The orbit gesture in flight: the pivot in main-view CSS pixels and, while
 * X/Y/Z is held, the world axis the rotation is locked to.
 */
export interface OrbitFeedback {
  x: number;
  y: number;
  lockAxis?: OrbitLockAxis | null;
}

/** A world direction in view space (x right, y up, depth toward the viewer). */
export interface ProjectedDirection {
  x: number;
  y: number;
  depth: number;
}

interface OrbitFeedbackOverlayProps {
  /** Current gesture, or null while not orbiting. Read after every frame. */
  read: () => OrbitFeedback | null;
  /** World directions → view space (see ViewportGizmo). Null while not ready. */
  project: (dirs: [number, number, number][]) => ProjectedDirection[] | null;
  /** Registers a callback fired after every rendered frame; returns unsubscribe. */
  subscribe: (cb: () => void) => () => void;
}

/** Trackball radius as a fraction of the viewport's shorter side. */
const RING_FRACTION = 0.42;
/** Pivot marker: ring radius and crosshair tick span (px). */
const PIVOT_RADIUS = 7;
const PIVOT_TICK_FROM = 10;
const PIVOT_TICK_TO = 16;

/** The three great circles: one per world axis, coloured like the gizmo. */
const AXES: {axis: OrbitLockAxis; dir: [number, number, number]; color: string}[] = [
  {axis: 'x', dir: [1, 0, 0], color: AXIS_COLORS.x},
  {axis: 'y', dir: [0, 1, 0], color: AXIS_COLORS.y},
  {axis: 'z', dir: [0, 0, 1], color: AXIS_COLORS.z},
];
const AXIS_DIRS = AXES.map(a => a.dir);
/** Ring stroke while free, locked-to-this-axis, or locked-to-another-axis. */
const RING_FREE = {opacity: '0.4', width: '1.5'};
const RING_LOCKED = {opacity: '0.95', width: '2.5'};
const RING_DIMMED = {opacity: '0.12', width: '1'};

/**
 * Rotation feedback over the point-cloud viewport: a faint viewport-sized
 * trackball centred on the orbit pivot, drawn as the three world-axis great
 * circles (gizmo colours) projected with the live camera so they turn with the
 * drag, plus a crosshair on the pivot itself. Everything is written straight to
 * the SVG from the render-loop callback (no React state per pointermove — see
 * IssueMarkers3DOverlay).
 */
function OrbitFeedbackOverlay({read, project, subscribe}: OrbitFeedbackOverlayProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const ringRefs = useRef<(SVGEllipseElement | null)[]>([]);
  const pivotRef = useRef<SVGGElement | null>(null);

  const update = useCallback(() => {
    const svg = svgRef.current;
    const pivot = pivotRef.current;
    if (!svg || !pivot) return;
    const fb = read();
    svg.dataset.active = fb ? 'true' : 'false';
    if (!fb) return;
    const w = svg.clientWidth || 1;
    const h = svg.clientHeight || 1;
    const r = RING_FRACTION * Math.min(w, h);
    pivot.setAttribute('transform', `translate(${fb.x} ${fb.y})`);
    const normals = project(AXIS_DIRS);
    if (!normals) return;
    // A great circle with unit normal n projects to an ellipse: the major axis
    // (r) runs perpendicular to n's screen direction, the minor axis (r·|n_z|)
    // along it. View y points up, screen y down.
    const lock = fb.lockAxis ?? null;
    normals.forEach((n, i) => {
      const ring = ringRefs.current[i];
      if (!ring) return;
      const style = !lock
        ? RING_FREE
        : lock === AXES[i].axis
          ? RING_LOCKED
          : RING_DIMMED;
      ring.setAttribute('stroke-opacity', style.opacity);
      ring.setAttribute('stroke-width', style.width);
      ring.dataset.locked = lock === AXES[i].axis ? 'true' : 'false';
      const angle = (Math.atan2(-n.y, n.x) * 180) / Math.PI;
      ring.setAttribute('rx', String(Math.max(0.5, r * Math.abs(n.depth))));
      ring.setAttribute('ry', String(r));
      ring.setAttribute('transform', `translate(${fb.x} ${fb.y}) rotate(${angle})`);
    });
  }, [read, project]);

  // Show/hide before paint on mount and whenever the reader changes; per-frame
  // afterwards.
  useLayoutEffect(update, [update]);
  useEffect(() => subscribe(update), [subscribe, update]);

  return (
    <svg
      ref={svgRef}
      aria-hidden="true"
      data-testid="orbit-feedback-overlay"
      data-active="false"
      className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-visible text-white opacity-0 transition-opacity duration-150 data-[active=true]:opacity-100"
    >
      {AXES.map((axis, i) => (
        <ellipse
          key={axis.color}
          ref={el => {
            ringRefs.current[i] = el;
          }}
          data-axis={axis.axis}
          rx={0}
          ry={0}
          fill="none"
          stroke={axis.color}
          strokeOpacity={0.4}
          strokeWidth={1.5}
          className="transition-[stroke-opacity,stroke-width] duration-100"
        />
      ))}
      <g ref={pivotRef} stroke="currentColor" strokeOpacity={0.9} strokeWidth={1.5}>
        <circle r={PIVOT_RADIUS} fill="none" />
        <circle r={1.75} fill="currentColor" stroke="none" />
        <line x1={PIVOT_TICK_FROM} y1={0} x2={PIVOT_TICK_TO} y2={0} />
        <line x1={-PIVOT_TICK_FROM} y1={0} x2={-PIVOT_TICK_TO} y2={0} />
        <line x1={0} y1={PIVOT_TICK_FROM} x2={0} y2={PIVOT_TICK_TO} />
        <line x1={0} y1={-PIVOT_TICK_FROM} x2={0} y2={-PIVOT_TICK_TO} />
      </g>
    </svg>
  );
}

export default memo(OrbitFeedbackOverlay);
