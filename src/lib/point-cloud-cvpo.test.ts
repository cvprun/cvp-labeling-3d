import {describe, expect, it} from 'vitest';

import {
  CVPO_HEADER_SIZE,
  CVPO_HIERARCHY_ENTRY_SIZE,
  assembleCvpoParts,
  cvpoOctreeIndex,
  decodeNodeChunk,
  encodeNodeChunk,
  nodePositionsFloat32,
  parseCvpoHeader,
  pointRecordBytes,
  quantize,
  serializeCvpoHeader,
  serializeHierarchy,
  type CvpoDimensions,
  type CvpoHeader,
  type CvpoNodePoints,
} from '@/lib/point-cloud-cvpo';

const ALL_DIMS: CvpoDimensions = {
  rgb: true,
  intensity: true,
  classification: true,
  origIndex: true,
};

const XYZ_ONLY: CvpoDimensions = {
  rgb: false,
  intensity: false,
  classification: false,
  origIndex: false,
};

function sampleHeader(overrides: Partial<CvpoHeader> = {}): CvpoHeader {
  return {
    version: 1,
    dimensions: ALL_DIMS,
    scale: [0.001, 0.001, 0.001],
    offset: [100, 200, 300],
    min: [90, 190, 290],
    max: [110, 210, 310],
    center: [100, 200, 300],
    halfSize: 16,
    spacing: 0.5,
    pointCount: 12345,
    nodeCount: 3,
    hierarchyOffset: CVPO_HEADER_SIZE,
    hierarchyByteSize: 96,
    ...overrides,
  };
}

function samplePoints(count: number): CvpoNodePoints {
  const points: CvpoNodePoints = {
    count,
    x: new Int32Array(count),
    y: new Int32Array(count),
    z: new Int32Array(count),
    r: new Uint8Array(count),
    g: new Uint8Array(count),
    b: new Uint8Array(count),
    intensity: new Uint16Array(count),
    classification: new Uint8Array(count),
    origIndex: new Uint32Array(count),
  };
  for (let i = 0; i < count; i++) {
    points.x[i] = i * 17 - 5000;
    points.y[i] = -i * 3 + 250;
    points.z[i] = (i % 7) * 1000;
    points.r![i] = i % 256;
    points.g![i] = (i * 3) % 256;
    points.b![i] = 255 - (i % 256);
    points.intensity![i] = (i * 111) % 65536;
    points.classification![i] = i % 32;
    points.origIndex![i] = i * 2 + 1;
  }
  return points;
}

describe('CVPO header', () => {
  it('round-trips through serialize/parse', () => {
    const header = sampleHeader();
    const parsed = parseCvpoHeader(serializeCvpoHeader(header));
    expect(parsed).toEqual(header);
  });

  it('round-trips partial dimension flags', () => {
    const header = sampleHeader({
      dimensions: {rgb: true, intensity: false, classification: false, origIndex: true},
    });
    const parsed = parseCvpoHeader(serializeCvpoHeader(header));
    expect(parsed.dimensions).toEqual(header.dimensions);
  });

  it('rejects a truncated buffer', () => {
    expect(() => parseCvpoHeader(new ArrayBuffer(10))).toThrow(/truncated/);
  });

  it('rejects a bad magic', () => {
    const buffer = serializeCvpoHeader(sampleHeader());
    new Uint8Array(buffer)[0] = 0x58;
    expect(() => parseCvpoHeader(buffer)).toThrow(/bad magic/);
  });

  it('rejects an unsupported version', () => {
    const buffer = serializeCvpoHeader(sampleHeader());
    new DataView(buffer).setUint16(4, 99, true);
    expect(() => parseCvpoHeader(buffer)).toThrow(/version 99/);
  });
});

describe('CVPO hierarchy', () => {
  it('serializes entries the COPC page parser reads back', () => {
    const entries = [
      {key: {level: 0, x: 0, y: 0, z: 0}, offset: 1000, byteSize: 512, pointCount: 100},
      {key: {level: 1, x: 1, y: 0, z: 1}, offset: 1512, byteSize: 256, pointCount: 40},
    ];
    const index = cvpoOctreeIndex(
      sampleHeader({nodeCount: 2, hierarchyByteSize: 64}),
      serializeHierarchy(entries)
    );
    expect(index.loadedNodes()).toHaveLength(2);
    expect(index.getNode({level: 1, x: 1, y: 0, z: 1})).toMatchObject({
      offset: 1512,
      byteSize: 256,
      pointCount: 40,
    });
  });
});

describe('quantize', () => {
  it('maps world coordinates onto the int32 grid', () => {
    expect(quantize(100.123, 0.001, 100)).toBe(123);
    expect(quantize(99.5, 0.001, 100)).toBe(-500);
  });
});

describe('node chunk codec', () => {
  it('round-trips all dimensions', async () => {
    const points = samplePoints(257);
    const chunk = await encodeNodeChunk(points, ALL_DIMS);
    const decoded = await decodeNodeChunk(chunk, 257, ALL_DIMS);
    expect(decoded.count).toBe(257);
    expect([...decoded.x]).toEqual([...points.x]);
    expect([...decoded.y]).toEqual([...points.y]);
    expect([...decoded.z]).toEqual([...points.z]);
    expect([...decoded.r!]).toEqual([...points.r!]);
    expect([...decoded.g!]).toEqual([...points.g!]);
    expect([...decoded.b!]).toEqual([...points.b!]);
    expect([...decoded.intensity!]).toEqual([...points.intensity!]);
    expect([...decoded.classification!]).toEqual([...points.classification!]);
    expect([...decoded.origIndex!]).toEqual([...points.origIndex!]);
  });

  it('round-trips xyz-only chunks', async () => {
    const points = samplePoints(64);
    const chunk = await encodeNodeChunk(points, XYZ_ONLY);
    const decoded = await decodeNodeChunk(chunk, 64, XYZ_ONLY);
    expect([...decoded.z]).toEqual([...points.z]);
    expect(decoded.r).toBeUndefined();
    expect(decoded.origIndex).toBeUndefined();
  });

  it('round-trips extreme int32 and u32 values', async () => {
    const points = samplePoints(4);
    points.x.set([2147483647, -2147483648, 0, -1]);
    points.origIndex!.set([4294967295, 0, 4294967294, 7]);
    const chunk = await encodeNodeChunk(points, ALL_DIMS);
    const decoded = await decodeNodeChunk(chunk, 4, ALL_DIMS);
    expect([...decoded.x]).toEqual([2147483647, -2147483648, 0, -1]);
    expect([...decoded.origIndex!]).toEqual([4294967295, 0, 4294967294, 7]);
  });

  it('rejects a chunk whose decompressed size mismatches', async () => {
    const chunk = await encodeNodeChunk(samplePoints(10), XYZ_ONLY);
    await expect(decodeNodeChunk(chunk, 11, XYZ_ONLY)).rejects.toThrow(/Corrupt/);
  });

  it('counts record bytes per dimension set', () => {
    expect(pointRecordBytes(XYZ_ONLY)).toBe(12);
    expect(pointRecordBytes(ALL_DIMS)).toBe(12 + 3 + 2 + 1 + 4);
  });
});

describe('nodePositionsFloat32', () => {
  it('dequantizes and re-centers to the cloud minimum', () => {
    const header = sampleHeader({
      scale: [0.5, 0.5, 0.5],
      offset: [10, 20, 30],
      min: [9, 19, 29],
    });
    const points: CvpoNodePoints = {
      count: 2,
      x: new Int32Array([2, -2]),
      y: new Int32Array([0, 4]),
      z: new Int32Array([6, 0]),
    };
    const positions = nodePositionsFloat32(points, header);
    // world = q*0.5 + offset; shifted by min
    expect([...positions]).toEqual([2, 1, 4, 0, 3, 1]);
  });
});

describe('assembleCvpo', () => {
  it('lays out header, hierarchy, and chunks with correct offsets', async () => {
    const nodeA = samplePoints(50);
    const nodeB = samplePoints(20);
    const chunkA = await encodeNodeChunk(nodeA, ALL_DIMS);
    const chunkB = await encodeNodeChunk(nodeB, ALL_DIMS);
    const parts = assembleCvpoParts(
      {
        version: 1,
        dimensions: ALL_DIMS,
        scale: [0.001, 0.001, 0.001],
        offset: [0, 0, 0],
        min: [0, 0, 0],
        max: [10, 10, 10],
        center: [5, 5, 5],
        halfSize: 5,
        spacing: 0.1,
        pointCount: 70,
      },
      [
        {entry: {key: {level: 0, x: 0, y: 0, z: 0}, pointCount: 50}, chunk: chunkA},
        {entry: {key: {level: 1, x: 0, y: 1, z: 0}, pointCount: 20}, chunk: chunkB},
      ]
    );
    const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
    const bytes = new Uint8Array(total);
    let cursor = 0;
    for (const part of parts) {
      bytes.set(new Uint8Array(part), cursor);
      cursor += part.byteLength;
    }
    const file = bytes.buffer;

    const header = parseCvpoHeader(file.slice(0, CVPO_HEADER_SIZE));
    expect(header.pointCount).toBe(70);
    expect(header.nodeCount).toBe(2);
    expect(header.hierarchyOffset).toBe(CVPO_HEADER_SIZE);
    expect(header.hierarchyByteSize).toBe(2 * CVPO_HIERARCHY_ENTRY_SIZE);

    const index = cvpoOctreeIndex(
      header,
      file.slice(
        header.hierarchyOffset,
        header.hierarchyOffset + header.hierarchyByteSize
      )
    );
    const root = index.getNode({level: 0, x: 0, y: 0, z: 0})!;
    const child = index.getNode({level: 1, x: 0, y: 1, z: 0})!;
    expect(root.offset).toBe(CVPO_HEADER_SIZE + header.hierarchyByteSize);
    expect(root.byteSize).toBe(chunkA.byteLength);
    expect(child.offset).toBe(root.offset + root.byteSize);
    expect(child.pointCount).toBe(20);

    // Range-slice one node out of the assembled file and decode it alone.
    const decoded = await decodeNodeChunk(
      file.slice(child.offset, child.offset + child.byteSize),
      child.pointCount,
      ALL_DIMS
    );
    expect([...decoded.x]).toEqual([...nodeB.x].slice(0, 20));
  });
});

describe('cvpoOctreeIndex', () => {
  it('produces an OctreeIndex with COPC-compatible bounds', () => {
    const header = sampleHeader({
      center: [8, 8, 8],
      halfSize: 8,
      min: [0, 0, 0],
      nodeCount: 1,
      hierarchyByteSize: CVPO_HIERARCHY_ENTRY_SIZE,
    });
    const hierarchy = serializeHierarchy([
      {key: {level: 1, x: 1, y: 0, z: 0}, offset: 500, byteSize: 100, pointCount: 10},
    ]);
    const index = cvpoOctreeIndex(header, hierarchy);
    expect(index.loadedPointCount()).toBe(10);
    const bounds = index.recenteredBounds({level: 1, x: 1, y: 0, z: 0});
    expect(bounds.min).toEqual([8, 0, 0]);
    expect(bounds.max).toEqual([16, 8, 8]);
  });
});
