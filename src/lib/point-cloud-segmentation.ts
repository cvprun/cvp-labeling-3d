/**
 * Pure helpers for screen-space point cloud segmentation: testing whether a
 * point's screen projection falls inside a drawn region, and resolving class
 * colors for per-point labels. The heavy projection loop lives in the editor
 * (it needs the live three.js camera); these stay framework-free for testing.
 */

/** Even-odd ray-casting test: is screen point (x, y) inside `polygon`? */
export function pointInPolygon(
  x: number,
  y: number,
  polygon: ReadonlyArray<readonly number[]>
): boolean {
  let inside = false;
  const n = polygon.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = polygon[i][0];
    const yi = polygon[i][1];
    const xj = polygon[j][0];
    const yj = polygon[j][1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

// ---- Surface-scope depth acceptance ------------------------------------------
// The GPU picking buffer stores one point index per pixel (the frontmost), so
// selecting only those indices misses points that share a pixel with a nearer
// neighbor on the same surface — visible as scattered unselected points when
// zooming in after a lasso. Instead the picking buffer is turned into a
// per-pixel depth map, and every projected point at (or just behind) that
// visible surface depth is accepted.

/** Relative depth tolerance: fraction of the surface depth itself. */
const SURFACE_DEPTH_REL_TOL = 0.01;
/** Absolute tolerance floor: fraction of the cloud's bounding-sphere radius. */
const SURFACE_DEPTH_ABS_TOL = 0.002;

/**
 * Is a point at view-space `depth` on (or negligibly behind) the visible
 * surface at its pixel? `surfaceDepth` is the frontmost picked depth for that
 * pixel (+Infinity when nothing rendered there — then nothing occludes the
 * point). The tolerance blends a relative term (pixel footprint grows with
 * distance under perspective) with a scene-scale floor (keeps orthographic /
 * near-zero depths from collapsing the tolerance).
 */
export function isNearSurfaceDepth(
  depth: number,
  surfaceDepth: number,
  sceneRadius: number
): boolean {
  if (!Number.isFinite(surfaceDepth)) {
    return true;
  }
  const tol = Math.max(
    Math.abs(surfaceDepth) * SURFACE_DEPTH_REL_TOL,
    sceneRadius * SURFACE_DEPTH_ABS_TOL
  );
  return depth <= surfaceDepth + tol;
}

// ---- Per-point segmentation mask RLE (persisted as point_segmentation) -------
// A point cloud's per-point membership for one class is a 0/1 sequence over the
// point order. We run-length encode it (runs of 0s and 1s, starting with 0s,
// COCO-style) and pack the run lengths as a Uint32 array → base64, in 1D over
// point indices.

function uint8ToBase64(u8: Uint8Array): string {
  let s = '';
  // Chunk to stay under argument-count limits on large arrays.
  const CHUNK = 0x8000;
  for (let i = 0; i < u8.length; i += CHUNK) {
    s += String.fromCharCode(...u8.subarray(i, i + CHUNK));
  }
  return btoa(s);
}

function base64ToUint8(b64: string): Uint8Array {
  const s = atob(b64);
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
}

/** Run-length encode a 0/1 membership mask to a base64 string. */
export function maskToRle(mask: Uint8Array | ArrayLike<number>): string {
  const runs: number[] = [];
  let current = 0; // runs start by counting leading zeros
  let len = 0;
  for (let i = 0; i < mask.length; i++) {
    const v = mask[i] ? 1 : 0;
    if (v === current) {
      len++;
    } else {
      runs.push(len);
      current = v;
      len = 1;
    }
  }
  runs.push(len);
  return uint8ToBase64(new Uint8Array(Uint32Array.from(runs).buffer));
}

/** Decode a base64 RLE string back into a length-`count` 0/1 mask. */
export function rleToMask(rle: string, count: number): Uint8Array {
  const mask = new Uint8Array(count);
  if (!rle) return mask;
  const bytes = base64ToUint8(rle);
  const runs = new Uint32Array(
    bytes.buffer,
    bytes.byteOffset,
    Math.floor(bytes.byteLength / 4)
  );
  let idx = 0;
  let value = 0; // first run is zeros
  for (let r = 0; r < runs.length && idx < count; r++) {
    const len = runs[r];
    if (value === 1) {
      for (let k = 0; k < len && idx < count; k++) mask[idx++] = 1;
    } else {
      idx += len;
    }
    value = value === 1 ? 0 : 1;
  }
  return mask;
}

// ---- Per-gesture label edit history (undo/redo) ------------------------------
// Each paint/erase/import gesture is recorded as a sparse patch: the indices it
// touched plus the label values before and after. Undo/redo replays the patch
// onto the live labels buffer, so memory cost scales with the gesture size, not
// the cloud size.

/** One reversible label edit: parallel arrays of touched indices and values. */
export interface SegPatch {
  indices: Uint32Array;
  prev: Uint16Array;
  next: Uint16Array;
  /** Instance-id values, present when the gesture also touched instances. */
  prevInstance?: Uint16Array;
  nextInstance?: Uint16Array;
}

/** Max retained gestures; beyond this the oldest undo entry is dropped. */
export const SEG_HISTORY_LIMIT = 50;

export interface SegHistory {
  undo: SegPatch[];
  redo: SegPatch[];
}

export function createSegHistory(): SegHistory {
  return {undo: [], redo: []};
}

/** Record a completed gesture. Clears the redo branch, caps the undo depth. */
export function pushSegPatch(history: SegHistory, patch: SegPatch): void {
  if (patch.indices.length === 0) {
    return;
  }
  history.undo.push(patch);
  if (history.undo.length > SEG_HISTORY_LIMIT) {
    history.undo.shift();
  }
  history.redo.length = 0;
}

/**
 * Revert the most recent gesture onto `labels` (and `instances` when the
 * patch carries them). Returns the touched indices (for a targeted repaint),
 * or null when there is nothing to undo.
 */
export function undoSegPatch(
  history: SegHistory,
  labels: Uint16Array,
  instances?: Uint16Array
): Uint32Array | null {
  const patch = history.undo.pop();
  if (!patch) {
    return null;
  }
  for (let k = 0; k < patch.indices.length; k++) {
    labels[patch.indices[k]] = patch.prev[k];
  }
  if (instances && patch.prevInstance) {
    for (let k = 0; k < patch.indices.length; k++) {
      instances[patch.indices[k]] = patch.prevInstance[k];
    }
  }
  history.redo.push(patch);
  return patch.indices;
}

/**
 * Re-apply the most recently undone gesture onto `labels` (and `instances`).
 * Returns the touched indices, or null when there is nothing to redo.
 */
export function redoSegPatch(
  history: SegHistory,
  labels: Uint16Array,
  instances?: Uint16Array
): Uint32Array | null {
  const patch = history.redo.pop();
  if (!patch) {
    return null;
  }
  for (let k = 0; k < patch.indices.length; k++) {
    labels[patch.indices[k]] = patch.next[k];
  }
  if (instances && patch.nextInstance) {
    for (let k = 0; k < patch.indices.length; k++) {
      instances[patch.indices[k]] = patch.nextInstance[k];
    }
  }
  history.undo.push(patch);
  return patch.indices;
}

/** Parse a #RGB / #RRGGBB hex color into normalized [r, g, b] floats (0–1). */
export function hexToRgbFloat(hex: string): [number, number, number] {
  let h = hex.replace('#', '').trim();
  if (h.length === 3) {
    h = h
      .split('')
      .map(c => c + c)
      .join('');
  }
  const int = parseInt(h, 16);
  if (Number.isNaN(int)) return [0.5, 0.5, 0.5];
  return [((int >> 16) & 255) / 255, ((int >> 8) & 255) / 255, (int & 255) / 255];
}
