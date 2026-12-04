import {describe, expect, it} from 'vitest';

import {OctreeIndex, type CopcInfo, type HierarchyEntry} from '@/lib/point-cloud-copc';
import type {LasHeader} from '@/lib/point-cloud-las';
import {
  aabbInsideFrustum,
  frustumPlanesFromMatrix,
  orthoProjectedPixelSize,
  projectedPixelSize,
  selectVisibleNodes,
  type FrustumPlane,
  type LodCamera,
} from '@/lib/point-cloud-lod';

// A frustum whose six planes accept every finite point (each half-space is the
// whole space): used to isolate budget/refinement logic from culling.
const ACCEPT_ALL: FrustumPlane[] = [
  [1, 0, 0, 1e9],
  [-1, 0, 0, 1e9],
  [0, 1, 0, 1e9],
  [0, -1, 0, 1e9],
  [0, 0, 1, 1e9],
  [0, 0, -1, 1e9],
];

const INFO: CopcInfo = {
  center: [0, 0, 0],
  halfSize: 100,
  spacing: 10,
  rootHierOffset: 0,
  rootHierSize: 0,
  gpsTimeRange: [0, 0],
};

function fakeHeader(): LasHeader {
  return {
    versionMajor: 1,
    versionMinor: 4,
    pointDataOffset: 0,
    pointDataFormat: 7,
    pointDataRecordLength: 36,
    pointCount: 0,
    scale: [1, 1, 1],
    offset: [0, 0, 0],
    min: [0, 0, 0],
    isCompressed: true,
  };
}

function node(
  level: number,
  x: number,
  y: number,
  z: number,
  pointCount: number
): HierarchyEntry {
  return {key: {level, x, y, z}, offset: 0, byteSize: 0, pointCount};
}

function camera(overrides: Partial<LodCamera> = {}): LodCamera {
  return {
    position: [0, 0, 500],
    frustumPlanes: ACCEPT_ALL,
    fovY: Math.PI / 3,
    screenHeight: 1000,
    ...overrides,
  };
}

describe('projectedPixelSize', () => {
  it('shrinks with distance', () => {
    const near = projectedPixelSize(10, 100, Math.PI / 3, 1000);
    const far = projectedPixelSize(10, 400, Math.PI / 3, 1000);
    expect(near).toBeGreaterThan(far);
  });

  it('is Infinity when the camera is inside the sphere', () => {
    expect(projectedPixelSize(50, 10, Math.PI / 3, 1000)).toBe(Infinity);
  });
});

describe('orthoProjectedPixelSize', () => {
  it('grows as the covered height shrinks (ortho zoom-in)', () => {
    expect(orthoProjectedPixelSize(10, 100, 1000)).toBe(200);
    expect(orthoProjectedPixelSize(10, 50, 1000)).toBe(400);
  });
});

describe('aabbInsideFrustum', () => {
  const plane: FrustumPlane[] = [[1, 0, 0, 0]]; // inside when x >= 0

  it('keeps a box on the inside', () => {
    expect(aabbInsideFrustum([1, 0, 0], [2, 1, 1], plane)).toBe(true);
  });

  it('culls a box fully outside', () => {
    expect(aabbInsideFrustum([-5, 0, 0], [-1, 1, 1], plane)).toBe(false);
  });

  it('keeps a box straddling the plane', () => {
    expect(aabbInsideFrustum([-1, 0, 0], [1, 1, 1], plane)).toBe(true);
  });
});

describe('frustumPlanesFromMatrix', () => {
  it('returns six normalized planes', () => {
    // A simple orthographic-ish matrix (identity) yields unit-length normals.
    const planes = frustumPlanesFromMatrix([
      1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
    ]);
    expect(planes).toHaveLength(6);
    for (const [a, b, c] of planes) {
      expect(Math.hypot(a, b, c)).toBeCloseTo(1, 5);
    }
  });
});

describe('selectVisibleNodes', () => {
  it('selects the root when it fits the budget', () => {
    const index = new OctreeIndex(fakeHeader(), INFO);
    index.addPage([node(0, 0, 0, 0, 100)]);

    const result = selectVisibleNodes(index, camera(), {pointBudget: 1000});
    expect(result.nodes.map(n => n.key.level)).toEqual([0]);
    expect(result.renderedPoints).toBe(100);
  });

  it('refines into children largest-on-screen first', () => {
    const index = new OctreeIndex(fakeHeader(), INFO);
    index.addPage([node(0, 0, 0, 0, 100), node(1, 0, 0, 0, 50), node(1, 1, 1, 1, 50)]);

    const result = selectVisibleNodes(index, camera(), {pointBudget: 1000});
    expect(result.nodes).toHaveLength(3);
    expect(result.renderedPoints).toBe(200);
    // Root is coarsest but nearest-to-center; children follow.
    expect(result.nodes[0].key.level).toBe(0);
  });

  it('stops adding nodes once the point budget is exhausted', () => {
    const index = new OctreeIndex(fakeHeader(), INFO);
    index.addPage([
      node(0, 0, 0, 0, 100),
      node(1, 0, 0, 0, 100),
      node(1, 1, 1, 1, 100),
    ]);

    const result = selectVisibleNodes(index, camera(), {pointBudget: 150});
    expect(result.renderedPoints).toBeLessThanOrEqual(150);
    expect(result.nodes.length).toBeLessThan(3);
  });

  it('culls nodes outside the frustum', () => {
    const index = new OctreeIndex(fakeHeader(), INFO);
    index.addPage([node(0, 0, 0, 0, 100)]);

    // Inside only when x >= 1e6 — the whole cube (|x| <= 100) is outside.
    const planes: FrustumPlane[] = [
      [1, 0, 0, -1e6],
      [1, 0, 0, -1e6],
      [1, 0, 0, -1e6],
      [1, 0, 0, -1e6],
      [1, 0, 0, -1e6],
      [1, 0, 0, -1e6],
    ];
    const result = selectVisibleNodes(index, camera({frustumPlanes: planes}), {
      pointBudget: 1000,
    });
    expect(result.nodes).toHaveLength(0);
  });

  it('surfaces unloaded child pages instead of descending through them', () => {
    const index = new OctreeIndex(fakeHeader(), INFO);
    index.addPage([
      node(0, 0, 0, 0, 100),
      // A child-page pointer (pointCount -1) at (1,0,0,0): its subtree is not
      // loaded yet.
      {key: {level: 1, x: 0, y: 0, z: 0}, offset: 4096, byteSize: 320, pointCount: -1},
    ]);

    const result = selectVisibleNodes(index, camera(), {pointBudget: 1000});
    expect(result.nodes.map(n => n.key.level)).toEqual([0]);
    expect(result.pendingPages).toHaveLength(1);
    expect(result.pendingPages[0].offset).toBe(4096);
  });

  it('drops small children but always keeps the root', () => {
    const index = new OctreeIndex(fakeHeader(), INFO);
    index.addPage([node(0, 0, 0, 0, 100), node(1, 0, 0, 0, 50), node(1, 1, 1, 1, 50)]);

    // Far away, both levels project well under 150 px.
    const far = camera({position: [0, 0, 1e5]});
    const result = selectVisibleNodes(index, far, {
      pointBudget: 1000,
      minScreenSize: 150,
    });
    expect(result.nodes.map(n => n.key.level)).toEqual([0]);
  });

  it('sizes nodes from the ortho view height, not the camera distance', () => {
    const index = new OctreeIndex(fakeHeader(), INFO);
    index.addPage([node(0, 0, 0, 0, 100), node(1, 0, 0, 0, 50), node(1, 1, 1, 1, 50)]);
    const options = {pointBudget: 1000, minScreenSize: 150};
    // The camera stays put; only the covered height (ortho zoom) changes.
    const ortho = (orthoViewHeight: number) =>
      camera({position: [0, 0, 1e5], orthoViewHeight});

    // Child radius ≈ 86.6: 2r / 4000 × 1000 ≈ 43 px (zoomed out) vs 2r / 400 × 1000 ≈ 433 px.
    expect(selectVisibleNodes(index, ortho(4000), options).nodes).toHaveLength(1);
    expect(selectVisibleNodes(index, ortho(400), options).nodes).toHaveLength(3);
  });
});
