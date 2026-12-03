// Automatic point cloud segmentation: the CloudCompare-style preprocessing
// pipeline (invalid-point mask → RANSAC plane removal → voxel-grid connected
// components) as pure functions over flat Float32Array positions. Points are
// never removed — persisted RLE labels index the original point order — so
// every stage only classifies points; the editor decides whether a class of
// points is labeled or hidden. Framework-free and deterministic (seeded PRNG)
// so the heavy math stays testable outside three.js and off the main thread.

/** Effective voxel counts per axis are capped so number-packed keys stay exact. */
const MAX_GRID_CELLS_PER_AXIS = 4096;
/** Clusters kept per run; smaller ones become noise (instance ids are Uint16). */
export const AUTOSEG_MAX_CLUSTERS = 255;
/** RANSAC iteration count — a dominant plane converges long before this. */
const RANSAC_ITERATIONS = 192;
/** Inliers are scored on at most this many sampled points, then finalized on all. */
const RANSAC_SCORE_SAMPLES = 100_000;

/** Deterministic 32-bit PRNG (mulberry32) so runs and tests are reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Flag points that carry no measurement: exact (0,0,0) — the common depth
 * camera "no return" placeholder — or any non-finite coordinate. Returns a
 * per-point mask (1 = invalid) and the flagged count.
 */
export function computeInvalidMask(positions: Float32Array): {
  mask: Uint8Array;
  count: number;
} {
  const n = Math.floor(positions.length / 3);
  const mask = new Uint8Array(n);
  let count = 0;
  for (let i = 0; i < n; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    if (
      (x === 0 && y === 0 && z === 0) ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(z)
    ) {
      mask[i] = 1;
      count++;
    }
  }
  return {mask, count};
}

export interface PlaneFit {
  /** Unit plane normal. */
  normal: [number, number, number];
  /** Plane offset: normal · p + d = 0 for points on the plane. */
  d: number;
  /** Per-point membership (1 = inlier), same length as the cloud. */
  mask: Uint8Array;
  count: number;
}

export interface FitPlaneOptions {
  /** Max point-to-plane distance for inliers (world units). */
  distanceThreshold: number;
  /** Points to ignore entirely (1 = excluded), e.g. invalid points. */
  excludeMask?: Uint8Array;
  /** PRNG seed for reproducible runs. */
  seed?: number;
}

/**
 * RANSAC dominant-plane fit: repeatedly sample 3 candidate points, score the
 * implied plane by inlier count on a bounded sample of the cloud, then run one
 * full pass with the best plane to build the final inlier mask. Returns null
 * when no plane reaches a minimal support (3 points) — e.g. fewer than 3
 * usable points or a degenerate cloud.
 */
export function fitPlaneRansac(
  positions: Float32Array,
  options: FitPlaneOptions
): PlaneFit | null {
  const n = Math.floor(positions.length / 3);
  const exclude = options.excludeMask;
  const candidates: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!exclude || exclude[i] === 0) candidates.push(i);
  }
  if (candidates.length < 3) return null;
  const rng = mulberry32(options.seed ?? 1);
  // Score on an evenly-strided subset so huge clouds stay fast; the stride
  // preserves spatial coverage, and the final mask pass still visits all points.
  const scoreStride = Math.max(1, Math.floor(candidates.length / RANSAC_SCORE_SAMPLES));
  const threshold = options.distanceThreshold;
  let bestScore = 0;
  let bestNormal: [number, number, number] | null = null;
  let bestD = 0;
  for (let iter = 0; iter < RANSAC_ITERATIONS; iter++) {
    const ia = candidates[Math.floor(rng() * candidates.length)];
    const ib = candidates[Math.floor(rng() * candidates.length)];
    const ic = candidates[Math.floor(rng() * candidates.length)];
    if (ia === ib || ib === ic || ia === ic) continue;
    const ax = positions[ia * 3];
    const ay = positions[ia * 3 + 1];
    const az = positions[ia * 3 + 2];
    const ux = positions[ib * 3] - ax;
    const uy = positions[ib * 3 + 1] - ay;
    const uz = positions[ib * 3 + 2] - az;
    const vx = positions[ic * 3] - ax;
    const vy = positions[ic * 3 + 1] - ay;
    const vz = positions[ic * 3 + 2] - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-12) continue; // collinear sample
    nx /= len;
    ny /= len;
    nz /= len;
    const d = -(nx * ax + ny * ay + nz * az);
    let score = 0;
    for (let k = 0; k < candidates.length; k += scoreStride) {
      const p = candidates[k];
      const dist = Math.abs(
        nx * positions[p * 3] +
          ny * positions[p * 3 + 1] +
          nz * positions[p * 3 + 2] +
          d
      );
      if (dist <= threshold) score++;
    }
    if (score > bestScore) {
      bestScore = score;
      bestNormal = [nx, ny, nz];
      bestD = d;
    }
  }
  if (!bestNormal) return null;
  const mask = new Uint8Array(n);
  let count = 0;
  const [nx, ny, nz] = bestNormal;
  for (const p of candidates) {
    const dist = Math.abs(
      nx * positions[p * 3] +
        ny * positions[p * 3 + 1] +
        nz * positions[p * 3 + 2] +
        bestD
    );
    if (dist <= threshold) {
      mask[p] = 1;
      count++;
    }
  }
  if (count < 3) return null;
  return {normal: bestNormal, d: bestD, mask, count};
}

export interface VoxelClusterOptions {
  /** Grid step (world units) — CloudCompare's "octree level" made explicit. */
  voxelSize: number;
  /** Clusters with fewer points than this become noise (id 0). */
  minClusterPoints: number;
  /** Points to ignore entirely (1 = excluded), e.g. invalid + plane points. */
  excludeMask?: Uint8Array;
}

export interface VoxelClusterResult {
  /** Per-point cluster id: 1..clusterCount (largest first), 0 = noise/excluded. */
  clusterIds: Uint16Array;
  /** Point counts per kept cluster, index k = cluster id k+1. */
  clusterSizes: number[];
  /** Points in sub-minimum or beyond-cap clusters (excluded points not counted). */
  noiseCount: number;
}

/**
 * Connected-component clustering on a voxel grid: quantize points into cells
 * of `voxelSize`, then flood-fill 26-connected occupied cells. Equivalent to
 * CloudCompare's Label Connected Components at grid step = voxelSize, and it
 * doubles as the downsampling accelerator — components are found per cell and
 * propagated back to every original point. Clusters are numbered largest-first;
 * clusters below `minClusterPoints` (or beyond AUTOSEG_MAX_CLUSTERS) collapse
 * to noise (id 0).
 */
export function clusterByVoxelGrid(
  positions: Float32Array,
  options: VoxelClusterOptions
): VoxelClusterResult {
  const n = Math.floor(positions.length / 3);
  const clusterIds = new Uint16Array(n);
  const exclude = options.excludeMask;
  // Bounding box of the included points.
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let included = 0;
  for (let i = 0; i < n; i++) {
    if (exclude && exclude[i]) continue;
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
    included++;
  }
  if (included === 0 || !(options.voxelSize > 0)) {
    return {clusterIds, clusterSizes: [], noiseCount: 0};
  }
  // Clamp the effective step so integer cell coordinates fit an exact
  // number-packed key (nx*ny*nz < 2^53) even for hostile voxel sizes.
  const spanMax = Math.max(maxX - minX, maxY - minY, maxZ - minZ);
  const step = Math.max(options.voxelSize, spanMax / MAX_GRID_CELLS_PER_AXIS || 0);
  const nx = Math.floor((maxX - minX) / step) + 1;
  const ny = Math.floor((maxY - minY) / step) + 1;
  const cellOf = (i: number): number => {
    const cx = Math.floor((positions[i * 3] - minX) / step);
    const cy = Math.floor((positions[i * 3 + 1] - minY) / step);
    const cz = Math.floor((positions[i * 3 + 2] - minZ) / step);
    return cx + nx * (cy + ny * cz);
  };
  // Occupied cells: key → sequential cell index; per-cell point lists.
  const cellIndex = new Map<number, number>();
  const cellPoints: number[][] = [];
  const cellKeys: number[] = [];
  for (let i = 0; i < n; i++) {
    if (exclude && exclude[i]) continue;
    const key = cellOf(i);
    let idx = cellIndex.get(key);
    if (idx === undefined) {
      idx = cellPoints.length;
      cellIndex.set(key, idx);
      cellPoints.push([]);
      cellKeys.push(key);
    }
    cellPoints[idx].push(i);
  }
  // Flood-fill 26-connected occupied cells into components.
  const cellComponent = new Int32Array(cellPoints.length).fill(-1);
  const components: number[][] = []; // component → cell indices
  const stack: number[] = [];
  for (let c = 0; c < cellPoints.length; c++) {
    if (cellComponent[c] !== -1) continue;
    const comp = components.length;
    components.push([]);
    cellComponent[c] = comp;
    stack.push(c);
    while (stack.length > 0) {
      const cur = stack.pop()!;
      components[comp].push(cur);
      const key = cellKeys[cur];
      const cz = Math.floor(key / (nx * ny));
      const rem = key - cz * nx * ny;
      const cy = Math.floor(rem / nx);
      const cx = rem - cy * nx;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0 && dz === 0) continue;
            const nnx = cx + dx;
            const nny = cy + dy;
            const nnz = cz + dz;
            if (nnx < 0 || nny < 0 || nnz < 0 || nnx >= nx || nny >= ny) continue;
            const nKey = nnx + nx * (nny + ny * nnz);
            const nIdx = cellIndex.get(nKey);
            if (nIdx === undefined || cellComponent[nIdx] !== -1) continue;
            cellComponent[nIdx] = comp;
            stack.push(nIdx);
          }
        }
      }
    }
  }
  // Order components by point count (largest first), keep those meeting the
  // minimum, cap the total, and stamp per-point ids.
  const compSizes = components.map(cells =>
    cells.reduce((sum, cell) => sum + cellPoints[cell].length, 0)
  );
  const order = components
    .map((_, k) => k)
    .sort((a, b) => compSizes[a] - compSizes[b])
    .reverse();
  const clusterSizes: number[] = [];
  let noiseCount = 0;
  for (const comp of order) {
    const size = compSizes[comp];
    const keep =
      size >= options.minClusterPoints && clusterSizes.length < AUTOSEG_MAX_CLUSTERS;
    if (keep) {
      clusterSizes.push(size);
      const id = clusterSizes.length;
      for (const cell of components[comp]) {
        for (const p of cellPoints[cell]) clusterIds[p] = id;
      }
    } else {
      noiseCount += size;
    }
  }
  return {clusterIds, clusterSizes, noiseCount};
}

export interface AutoSegmentParams {
  /** Clustering grid step (world units). */
  voxelSize: number;
  /** Clusters smaller than this become noise. */
  minClusterPoints: number;
  /** Flag exact-(0,0,0)/non-finite points and exclude them from processing. */
  excludeInvalid: boolean;
  /** Detect and split off the dominant plane (table/ground) before clustering. */
  removePlane: boolean;
  /** RANSAC inlier distance for the plane (world units). */
  planeDistance: number;
  /** PRNG seed (reproducible runs). */
  seed?: number;
}

export interface AutoSegmentResult {
  /** Per-point cluster id: 1..clusterCount (largest first), 0 = none. */
  clusterIds: Uint16Array;
  /** Point counts per cluster, index k = cluster id k+1. */
  clusterSizes: number[];
  /** Invalid-point mask (1 = invalid), null when detection was off. */
  invalidMask: Uint8Array | null;
  invalidCount: number;
  /** Dominant-plane inlier mask (1 = plane), null when removal was off/failed. */
  planeMask: Uint8Array | null;
  planeCount: number;
  /** Processed points that ended up in no kept cluster. */
  noiseCount: number;
}

/**
 * Full auto-segmentation pipeline: invalid-point mask → optional dominant
 * plane removal → voxel-grid connected components on the remaining points.
 */
export function autoSegment(
  positions: Float32Array,
  params: AutoSegmentParams
): AutoSegmentResult {
  const n = Math.floor(positions.length / 3);
  let invalidMask: Uint8Array | null = null;
  let invalidCount = 0;
  if (params.excludeInvalid) {
    const invalid = computeInvalidMask(positions);
    invalidMask = invalid.mask;
    invalidCount = invalid.count;
  }
  let planeMask: Uint8Array | null = null;
  let planeCount = 0;
  if (params.removePlane) {
    const fit = fitPlaneRansac(positions, {
      distanceThreshold: params.planeDistance,
      excludeMask: invalidMask ?? undefined,
      seed: params.seed,
    });
    if (fit) {
      planeMask = fit.mask;
      planeCount = fit.count;
    }
  }
  // Exclude invalid + plane points from clustering.
  let excludeMask: Uint8Array | undefined;
  if (invalidMask && planeMask) {
    excludeMask = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      excludeMask[i] = invalidMask[i] | planeMask[i];
    }
  } else {
    excludeMask = invalidMask ?? planeMask ?? undefined;
  }
  const clusters = clusterByVoxelGrid(positions, {
    voxelSize: params.voxelSize,
    minClusterPoints: params.minClusterPoints,
    excludeMask,
  });
  return {
    clusterIds: clusters.clusterIds,
    clusterSizes: clusters.clusterSizes,
    invalidMask,
    invalidCount,
    planeMask,
    planeCount,
    noiseCount: clusters.noiseCount,
  };
}
