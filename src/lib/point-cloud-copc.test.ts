import {describe, expect, it} from 'vitest';

import {
  OctreeIndex,
  childKeys,
  nodeBounds,
  parseCopc,
  parseHierarchyPage,
  voxelKeyToString,
  type CopcInfo,
  type HierarchyEntry,
} from '@/lib/point-cloud-copc';

interface CopcFixtureOpts {
  center?: [number, number, number];
  halfSize?: number;
  spacing?: number;
  rootHierOffset?: number;
  rootHierSize?: number;
  min?: [number, number, number];
  pointCount?: number;
  userId?: string;
  recordId?: number;
}

/** Build a minimal LAS 1.4 header + copc info VLR the parser can read. */
function buildCopcFixture(opts: CopcFixtureOpts = {}): ArrayBuffer {
  const {
    center = [10, 20, 30],
    halfSize = 64,
    spacing = 4,
    rootHierOffset = 1000,
    rootHierSize = 320,
    min = [1, 2, 3],
    pointCount = 500,
    userId = 'copc',
    recordId = 1,
  } = opts;

  const headerSize = 375;
  const vlrPayload = 160;
  const buffer = new ArrayBuffer(headerSize + 54 + vlrPayload);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  // LAS magic + version 1.4
  bytes[0] = 0x4c; // L
  bytes[1] = 0x41; // A
  bytes[2] = 0x53; // S
  bytes[3] = 0x46; // F
  view.setUint8(24, 1);
  view.setUint8(25, 4);
  view.setUint16(94, headerSize, true);
  view.setUint32(96, headerSize + 54 + vlrPayload, true); // pointDataOffset
  view.setUint32(100, 1, true); // numberOfVLRs
  view.setUint8(104, 7); // PDRF 7
  view.setUint16(105, 36, true); // record length
  view.setUint32(107, 0, true); // legacy count 0 -> use 64-bit
  // scale/offset
  for (let i = 0; i < 3; i++) {
    view.setFloat64(131 + i * 8, 0.001, true);
    view.setFloat64(155 + i * 8, 0, true);
  }
  // bbox: maxX minX maxY minY maxZ minZ at 179,187,195,203,211,219
  view.setFloat64(187, min[0], true);
  view.setFloat64(203, min[1], true);
  view.setFloat64(219, min[2], true);
  view.setBigUint64(247, BigInt(pointCount), true); // 1.4 point count

  // copc info VLR header at offset 375
  const vh = headerSize;
  new TextEncoder().encodeInto(userId, bytes.subarray(vh + 2, vh + 18));
  view.setUint16(vh + 18, recordId, true);
  view.setUint16(vh + 20, vlrPayload, true);

  // copc info payload at 375 + 54
  const p = headerSize + 54;
  view.setFloat64(p, center[0], true);
  view.setFloat64(p + 8, center[1], true);
  view.setFloat64(p + 16, center[2], true);
  view.setFloat64(p + 24, halfSize, true);
  view.setFloat64(p + 32, spacing, true);
  view.setBigUint64(p + 40, BigInt(rootHierOffset), true);
  view.setBigUint64(p + 48, BigInt(rootHierSize), true);
  view.setFloat64(p + 56, 100, true); // gps min
  view.setFloat64(p + 64, 200, true); // gps max

  return buffer;
}

/** Build a hierarchy page buffer from entries. */
function buildHierarchyPage(entries: HierarchyEntry[]): ArrayBuffer {
  const buffer = new ArrayBuffer(entries.length * 32);
  const view = new DataView(buffer);
  entries.forEach((e, i) => {
    const b = i * 32;
    view.setInt32(b, e.key.level, true);
    view.setInt32(b + 4, e.key.x, true);
    view.setInt32(b + 8, e.key.y, true);
    view.setInt32(b + 12, e.key.z, true);
    view.setBigUint64(b + 16, BigInt(e.offset), true);
    view.setInt32(b + 24, e.byteSize, true);
    view.setInt32(b + 28, e.pointCount, true);
  });
  return buffer;
}

const INFO: CopcInfo = {
  center: [10, 20, 30],
  halfSize: 64,
  spacing: 4,
  rootHierOffset: 1000,
  rootHierSize: 320,
  gpsTimeRange: [100, 200],
};

describe('parseCopc', () => {
  it('parses the LAS header and copc info VLR', () => {
    const {header, info} = parseCopc(buildCopcFixture());
    expect(header.versionMinor).toBe(4);
    expect(header.pointCount).toBe(500);
    expect(info.center).toEqual([10, 20, 30]);
    expect(info.halfSize).toBe(64);
    expect(info.spacing).toBe(4);
    expect(info.rootHierOffset).toBe(1000);
    expect(info.rootHierSize).toBe(320);
    expect(info.gpsTimeRange).toEqual([100, 200]);
  });

  it('throws when the copc info VLR is absent', () => {
    expect(() => parseCopc(buildCopcFixture({userId: 'laszip encoded'}))).toThrow(
      'Not a COPC file'
    );
    expect(() => parseCopc(buildCopcFixture({recordId: 22}))).toThrow(
      'Not a COPC file'
    );
  });
});

describe('parseHierarchyPage', () => {
  it('parses 32-byte entries including child-page pointers', () => {
    const entries: HierarchyEntry[] = [
      {key: {level: 0, x: 0, y: 0, z: 0}, offset: 2000, byteSize: 400, pointCount: 120},
      {key: {level: 1, x: 1, y: 0, z: 1}, offset: 5000, byteSize: 320, pointCount: -1},
    ];
    const parsed = parseHierarchyPage(buildHierarchyPage(entries));
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toEqual(entries[0]);
    expect(parsed[1].pointCount).toBe(-1);
    expect(parsed[1].key).toEqual({level: 1, x: 1, y: 0, z: 1});
  });
});

describe('nodeBounds', () => {
  it('returns the full cube for the root node', () => {
    const b = nodeBounds({level: 0, x: 0, y: 0, z: 0}, INFO);
    expect(b.min).toEqual([10 - 64, 20 - 64, 30 - 64]);
    expect(b.max).toEqual([10 + 64, 20 + 64, 30 + 64]);
  });

  it('subdivides by 2^level per axis', () => {
    // level 1: cell size = 128/2 = 64. node (1,0,0) starts at min + 64 on X.
    const b = nodeBounds({level: 1, x: 1, y: 0, z: 0}, INFO);
    expect(b.min).toEqual([10, 20 - 64, 30 - 64]);
    expect(b.max).toEqual([10 + 64, 20, 30]);
  });
});

describe('childKeys', () => {
  it('returns the 8 octant children at the next level', () => {
    const kids = childKeys({level: 0, x: 0, y: 0, z: 0});
    expect(kids).toHaveLength(8);
    expect(kids.every(k => k.level === 1)).toBe(true);
    expect(kids).toContainEqual({level: 1, x: 0, y: 0, z: 0});
    expect(kids).toContainEqual({level: 1, x: 1, y: 1, z: 1});
  });
});

describe('OctreeIndex', () => {
  function makeIndex(): OctreeIndex {
    const {header, info} = parseCopc(buildCopcFixture({min: [1, 2, 3]}));
    return new OctreeIndex(header, info);
  }

  it('separates nodes from child-page pointers and totals points', () => {
    const index = makeIndex();
    index.addPage([
      {key: {level: 0, x: 0, y: 0, z: 0}, offset: 2000, byteSize: 400, pointCount: 120},
      {key: {level: 1, x: 0, y: 0, z: 0}, offset: 3000, byteSize: 300, pointCount: 80},
      {key: {level: 2, x: 1, y: 1, z: 1}, offset: 9000, byteSize: 64, pointCount: -1},
    ]);

    expect(index.loadedNodes()).toHaveLength(2);
    expect(index.loadedPointCount()).toBe(200);
    expect(index.getNode({level: 0, x: 0, y: 0, z: 0})?.offset).toBe(2000);
    expect(index.childPagePointer({level: 2, x: 1, y: 1, z: 1})?.offset).toBe(9000);
    expect(index.getNode({level: 2, x: 1, y: 1, z: 1})).toBeUndefined();
  });

  it('recenters bounds by the header bbox minimum to match the decoder', () => {
    const index = makeIndex();
    const raw = index.bounds({level: 0, x: 0, y: 0, z: 0});
    const shifted = index.recenteredBounds({level: 0, x: 0, y: 0, z: 0});
    expect(shifted.min).toEqual([raw.min[0] - 1, raw.min[1] - 2, raw.min[2] - 3]);
    expect(shifted.max).toEqual([raw.max[0] - 1, raw.max[1] - 2, raw.max[2] - 3]);
  });
});

describe('voxelKeyToString', () => {
  it('formats a stable map key', () => {
    expect(voxelKeyToString({level: 3, x: 5, y: 2, z: 7})).toBe('3-5-2-7');
  });
});
