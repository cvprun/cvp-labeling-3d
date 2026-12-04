// View-dependent LOD node selection for COPC octrees.
//
// Given an OctreeIndex (node bounds + point counts) and a camera, decide which
// octree nodes to render this frame: frustum-cull, rank by on-screen size, and
// fill up to a point budget parent-before-child so coarse levels always cover
// the finer ones. Pure and framework-free — the canvas turns the result into
// THREE.Points pools. Mirrors the selection strategy Potree/COPC viewers use.

import {
  childKeys,
  voxelKeyToString,
  type HierarchyEntry,
  type OctreeIndex,
  type VoxelKey,
} from '@/lib/point-cloud-copc';

/** Plane as `[a, b, c, d]`; a point is inside when `a*x+b*y+c*z+d >= 0`. */
export type FrustumPlane = [number, number, number, number];

export interface LodCamera {
  position: [number, number, number];
  /** Six frustum planes (right, left, bottom, top, far, near). */
  frustumPlanes: FrustumPlane[];
  /** Vertical field of view in radians. */
  fovY: number;
  /** Viewport height in pixels. */
  screenHeight: number;
  /**
   * World height the viewport covers, for an orthographic camera. When set,
   * node sizes come from it (ortho zoom scales the frustum, not the camera
   * distance) and `fovY` is ignored.
   */
  orthoViewHeight?: number;
}

export interface LodSelectionOptions {
  /** Maximum total points to render across the selected nodes. */
  pointBudget: number;
  /**
   * Skip nodes whose projected size is below this many pixels. The root is
   * exempt (only frustum-culled) so a zoomed-out view never goes blank.
   */
  minScreenSize?: number;
}

export interface SelectedNode {
  key: VoxelKey;
  entry: HierarchyEntry;
  /** Projected on-screen size in pixels (larger = closer/bigger). */
  screenSize: number;
  distance: number;
}

export interface LodSelection {
  nodes: SelectedNode[];
  renderedPoints: number;
  /** Child hierarchy pages the traversal reached but that aren't loaded yet. */
  pendingPages: HierarchyEntry[];
}

const DEFAULT_MIN_SCREEN_SIZE = 1;

/**
 * Projected pixel size of a sphere of `radius` at `distance`, given the
 * camera's vertical FOV and viewport height. Returns Infinity when the camera
 * sits inside the sphere (always render such a node).
 */
export function projectedPixelSize(
  radius: number,
  distance: number,
  fovY: number,
  screenHeight: number
): number {
  if (distance <= radius || distance < 1e-6) {
    return Number.POSITIVE_INFINITY;
  }
  const slope = Math.tan(fovY / 2);
  return (radius / (distance * slope)) * screenHeight;
}

/**
 * Projected pixel size of a sphere of `radius` under an orthographic camera
 * whose viewport covers `viewHeight` world units — the same measure
 * `projectedPixelSize` gives a perspective camera, minus the distance.
 */
export function orthoProjectedPixelSize(
  radius: number,
  viewHeight: number,
  screenHeight: number
): number {
  if (!(viewHeight > 0)) {
    return Number.POSITIVE_INFINITY;
  }
  return ((2 * radius) / viewHeight) * screenHeight;
}

/**
 * AABB-vs-frustum test. Returns false only when the box is fully outside at
 * least one plane (conservative: may keep boxes straddling a corner).
 */
export function aabbInsideFrustum(
  min: [number, number, number],
  max: [number, number, number],
  planes: FrustumPlane[]
): boolean {
  for (const [a, b, c, d] of planes) {
    // Positive vertex: the AABB corner farthest along the plane normal.
    const px = a >= 0 ? max[0] : min[0];
    const py = b >= 0 ? max[1] : min[1];
    const pz = c >= 0 ? max[2] : min[2];
    if (a * px + b * py + c * pz + d < 0) {
      return false;
    }
  }
  return true;
}

/**
 * Extract six normalized frustum planes from a column-major view-projection
 * matrix (THREE `elements` order), matching THREE.Frustum's convention so the
 * canvas can pass `projectionMatrix · matrixWorldInverse` directly.
 */
export function frustumPlanesFromMatrix(me: ArrayLike<number>): FrustumPlane[] {
  const plane = (x: number, y: number, z: number, w: number): FrustumPlane => {
    const inv = 1 / Math.hypot(x, y, z) || 0;
    return [x * inv, y * inv, z * inv, w * inv];
  };
  return [
    plane(me[3] - me[0], me[7] - me[4], me[11] - me[8], me[15] - me[12]),
    plane(me[3] + me[0], me[7] + me[4], me[11] + me[8], me[15] + me[12]),
    plane(me[3] + me[1], me[7] + me[5], me[11] + me[9], me[15] + me[13]),
    plane(me[3] - me[1], me[7] - me[5], me[11] - me[9], me[15] - me[13]),
    plane(me[3] - me[2], me[7] - me[6], me[11] - me[10], me[15] - me[14]),
    plane(me[3] + me[2], me[7] + me[6], me[11] + me[10], me[15] + me[14]),
  ];
}

interface Candidate {
  key: VoxelKey;
  screenSize: number;
  distance: number;
}

/** Evaluate a node's visibility and screen size; null when culled. */
function evaluate(
  index: OctreeIndex,
  key: VoxelKey,
  camera: LodCamera,
  minScreenSize: number
): Candidate | null {
  const bounds = index.recenteredBounds(key);
  if (!aabbInsideFrustum(bounds.min, bounds.max, camera.frustumPlanes)) {
    return null;
  }
  const cx = (bounds.min[0] + bounds.max[0]) / 2;
  const cy = (bounds.min[1] + bounds.max[1]) / 2;
  const cz = (bounds.min[2] + bounds.max[2]) / 2;
  const radius =
    Math.hypot(
      bounds.max[0] - bounds.min[0],
      bounds.max[1] - bounds.min[1],
      bounds.max[2] - bounds.min[2]
    ) / 2;
  const distance = Math.hypot(
    cx - camera.position[0],
    cy - camera.position[1],
    cz - camera.position[2]
  );
  const screenSize =
    camera.orthoViewHeight !== undefined
      ? orthoProjectedPixelSize(radius, camera.orthoViewHeight, camera.screenHeight)
      : projectedPixelSize(radius, distance, camera.fovY, camera.screenHeight);
  // The root always draws (when on screen): it is the coarsest cover there is.
  if (key.level > 0 && screenSize < minScreenSize) {
    return null;
  }
  return {key, screenSize, distance};
}

/**
 * Select the octree nodes to render this frame. Traverses largest-on-screen
 * first, adding loaded nodes until the point budget is reached; children are
 * only visited after their parent so coarse levels always back the fine ones.
 * Keys that resolve only to an unloaded child page are surfaced in
 * `pendingPages` for the caller to Range-fetch and then re-run.
 */
export function selectVisibleNodes(
  index: OctreeIndex,
  camera: LodCamera,
  options: LodSelectionOptions
): LodSelection {
  const minScreenSize = options.minScreenSize ?? DEFAULT_MIN_SCREEN_SIZE;
  const nodes: SelectedNode[] = [];
  const pendingPages: HierarchyEntry[] = [];
  const seenPending = new Set<string>();
  let renderedPoints = 0;

  // Max-priority by screenSize. Node counts per frame are modest, so a
  // sorted-array queue is simpler than a binary heap and fast enough.
  const queue: Candidate[] = [];
  const push = (c: Candidate | null) => {
    if (c) {
      queue.push(c);
    }
  };
  const popMax = (): Candidate | undefined => {
    if (queue.length === 0) {
      return undefined;
    }
    let bestIdx = 0;
    for (let i = 1; i < queue.length; i++) {
      if (queue[i].screenSize > queue[bestIdx].screenSize) {
        bestIdx = i;
      }
    }
    return queue.splice(bestIdx, 1)[0];
  };

  push(evaluate(index, {level: 0, x: 0, y: 0, z: 0}, camera, minScreenSize));

  while (queue.length > 0) {
    const item = popMax()!;
    const node = index.getNode(item.key);
    if (node) {
      if (renderedPoints + node.pointCount > options.pointBudget) {
        // Budget spent on the coarser (already-added) nodes; stop refining.
        break;
      }
      nodes.push({
        key: item.key,
        entry: node,
        screenSize: item.screenSize,
        distance: item.distance,
      });
      renderedPoints += node.pointCount;
    } else {
      const pointer = index.childPagePointer(item.key);
      if (pointer) {
        const id = voxelKeyToString(item.key);
        if (!seenPending.has(id)) {
          seenPending.add(id);
          pendingPages.push(pointer);
        }
        // Can't descend past an unloaded page this frame.
        continue;
      }
    }
    for (const child of childKeys(item.key)) {
      if (index.getNode(child) || index.childPagePointer(child)) {
        push(evaluate(index, child, camera, minScreenSize));
      }
    }
  }

  return {nodes, renderedPoints, pendingPages};
}
