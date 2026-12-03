import {describe, expect, it} from 'vitest';

import {
  AUTOSEG_MAX_CLUSTERS,
  autoSegment,
  clusterByVoxelGrid,
  computeInvalidMask,
  fitPlaneRansac,
} from '@/lib/point-cloud-autoseg';

/** Deterministic pseudo-random jitter so synthetic clouds are reproducible. */
function jitter(i: number, scale: number): number {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return (x - Math.floor(x) - 0.5) * 2 * scale;
}

/** Dense axis-aligned box of points centered at (cx, cy, cz). */
function boxPoints(
  cx: number,
  cy: number,
  cz: number,
  size: number,
  perAxis: number
): number[] {
  const out: number[] = [];
  for (let ix = 0; ix < perAxis; ix++) {
    for (let iy = 0; iy < perAxis; iy++) {
      for (let iz = 0; iz < perAxis; iz++) {
        out.push(
          cx + (ix / (perAxis - 1) - 0.5) * size,
          cy + (iy / (perAxis - 1) - 0.5) * size,
          cz + (iz / (perAxis - 1) - 0.5) * size
        );
      }
    }
  }
  return out;
}

/** Flat z = z0 plane patch spanning [0, extent]² with slight jitter. */
function planePoints(z0: number, extent: number, perAxis: number): number[] {
  const out: number[] = [];
  let k = 0;
  for (let ix = 0; ix < perAxis; ix++) {
    for (let iy = 0; iy < perAxis; iy++) {
      out.push(
        (ix / (perAxis - 1)) * extent,
        (iy / (perAxis - 1)) * extent,
        z0 + jitter(k++, 0.002)
      );
    }
  }
  return out;
}

describe('computeInvalidMask', () => {
  it('flags exact-origin and non-finite points', () => {
    const positions = new Float32Array([
      1,
      2,
      3, //
      0,
      0,
      0, //
      NaN,
      1,
      1, //
      0,
      0,
      1,
    ]);
    const {mask, count} = computeInvalidMask(positions);
    expect([...mask]).toEqual([0, 1, 1, 0]);
    expect(count).toBe(2);
  });

  it('handles an empty cloud', () => {
    const {mask, count} = computeInvalidMask(new Float32Array(0));
    expect(mask.length).toBe(0);
    expect(count).toBe(0);
  });
});

describe('fitPlaneRansac', () => {
  it('finds the dominant plane and its inliers', () => {
    const plane = planePoints(0, 10, 40); // 1600 points at z ≈ 0
    const box = boxPoints(5, 5, 2, 1, 6); // 216 points floating above
    const positions = new Float32Array([...plane, ...box]);
    const fit = fitPlaneRansac(positions, {distanceThreshold: 0.05, seed: 7});
    expect(fit).not.toBeNull();
    // Normal is ±Z for a z = 0 plane.
    expect(Math.abs(fit!.normal[2])).toBeGreaterThan(0.99);
    expect(fit!.count).toBeGreaterThanOrEqual(1590);
    expect(fit!.count).toBeLessThanOrEqual(1600);
    // Box points are not inliers.
    const planeCount = plane.length / 3;
    for (let i = planeCount; i < positions.length / 3; i++) {
      expect(fit!.mask[i]).toBe(0);
    }
  });

  it('honors the exclude mask', () => {
    const plane = planePoints(0, 10, 30);
    const positions = new Float32Array(plane);
    const exclude = new Uint8Array(plane.length / 3).fill(1);
    expect(
      fitPlaneRansac(positions, {distanceThreshold: 0.05, excludeMask: exclude})
    ).toBeNull();
  });

  it('returns null for degenerate input', () => {
    expect(
      fitPlaneRansac(new Float32Array([0, 0, 0, 1, 1, 1]), {distanceThreshold: 0.1})
    ).toBeNull();
  });
});

describe('clusterByVoxelGrid', () => {
  it('separates distant boxes into size-ordered clusters', () => {
    const big = boxPoints(0, 0, 0, 2, 8); // 512 points
    const small = boxPoints(20, 0, 0, 2, 5); // 125 points
    const positions = new Float32Array([...big, ...small]);
    const {clusterIds, clusterSizes, noiseCount} = clusterByVoxelGrid(positions, {
      voxelSize: 1,
      minClusterPoints: 10,
    });
    expect(clusterSizes).toEqual([512, 125]);
    expect(noiseCount).toBe(0);
    // Largest box is cluster 1, the other cluster 2.
    expect(clusterIds[0]).toBe(1);
    expect(clusterIds[big.length / 3]).toBe(2);
  });

  it('merges neighbors within one grid step and drops sub-minimum clusters', () => {
    // Two boxes 1 apart merge at voxelSize 2; a lone far point becomes noise.
    const a = boxPoints(0, 0, 0, 2, 5);
    const b = boxPoints(3, 0, 0, 2, 5);
    const positions = new Float32Array([...a, ...b, 100, 100, 100]);
    const {clusterSizes, noiseCount} = clusterByVoxelGrid(positions, {
      voxelSize: 2,
      minClusterPoints: 5,
    });
    expect(clusterSizes).toEqual([250]);
    expect(noiseCount).toBe(1);
  });

  it('respects the exclude mask and empty input', () => {
    const a = boxPoints(0, 0, 0, 2, 5);
    const positions = new Float32Array(a);
    const exclude = new Uint8Array(a.length / 3).fill(1);
    const excluded = clusterByVoxelGrid(positions, {
      voxelSize: 1,
      minClusterPoints: 1,
      excludeMask: exclude,
    });
    expect(excluded.clusterSizes).toEqual([]);
    expect([...excluded.clusterIds].every(v => v === 0)).toBe(true);
    const empty = clusterByVoxelGrid(new Float32Array(0), {
      voxelSize: 1,
      minClusterPoints: 1,
    });
    expect(empty.clusterSizes).toEqual([]);
  });

  it('caps the kept cluster count', () => {
    // More single-point clusters than the cap, spaced far apart.
    const pts: number[] = [];
    for (let i = 0; i < AUTOSEG_MAX_CLUSTERS + 20; i++) {
      pts.push(i * 100, 0, 0);
    }
    const {clusterSizes, noiseCount} = clusterByVoxelGrid(new Float32Array(pts), {
      voxelSize: 1,
      minClusterPoints: 1,
    });
    expect(clusterSizes.length).toBe(AUTOSEG_MAX_CLUSTERS);
    expect(noiseCount).toBe(20);
  });
});

describe('autoSegment', () => {
  it('runs the full pipeline: invalid → plane → clusters', () => {
    const plane = planePoints(0, 20, 50); // 2500 table points
    const boxA = boxPoints(5, 5, 1.5, 1.6, 7); // 343 points on the table
    const boxB = boxPoints(14, 12, 1.5, 1.6, 6); // 216 points on the table
    const invalid = [0, 0, 0, 0, 0, 0]; // 2 depth-camera misses
    const stray = [40, 40, 9]; // 1 noise point
    const positions = new Float32Array([
      ...plane,
      ...boxA,
      ...boxB,
      ...invalid,
      ...stray,
    ]);
    const result = autoSegment(positions, {
      voxelSize: 0.6,
      minClusterPoints: 10,
      excludeInvalid: true,
      removePlane: true,
      planeDistance: 0.05,
      seed: 3,
    });
    expect(result.invalidCount).toBe(2);
    expect(result.planeCount).toBeGreaterThanOrEqual(2400);
    expect(result.clusterSizes).toEqual([343, 216]);
    expect(result.noiseCount).toBe(1);
    // Cluster ids follow size order: boxA = 1, boxB = 2.
    const boxAStart = plane.length / 3;
    const boxBStart = boxAStart + boxA.length / 3;
    expect(result.clusterIds[boxAStart]).toBe(1);
    expect(result.clusterIds[boxBStart]).toBe(2);
    // Plane and invalid points belong to no cluster.
    expect(result.clusterIds[0]).toBe(0);
    expect(result.clusterIds[positions.length / 3 - 2]).toBe(0);
  });

  it('clusters everything when plane removal and invalid handling are off', () => {
    const boxA = boxPoints(0, 0, 0, 2, 5);
    const positions = new Float32Array([...boxA, 0, 0, 0]);
    const result = autoSegment(positions, {
      voxelSize: 1,
      minClusterPoints: 1,
      excludeInvalid: false,
      removePlane: false,
      planeDistance: 0.1,
    });
    expect(result.invalidMask).toBeNull();
    expect(result.planeMask).toBeNull();
    // The origin point is included and joins the box cluster or its own.
    const total = result.clusterSizes.reduce((a, b) => a + b, 0);
    expect(total + result.noiseCount).toBe(positions.length / 3);
  });
});
