import {describe, expect, it} from 'vitest';

import {
  CVPO_HEADER_SIZE,
  cvpoOctreeIndex,
  decodeNodeChunk,
  nodePositionsFloat32,
  parseCvpoHeader,
  type CvpoHeader,
} from '@/lib/point-cloud-cvpo';
import {
  buildCvpo,
  bufferInput,
  lasSource,
  parsedCloudSource,
  type OctreeBuildResult,
  type OctreeBuildSource,
  type PointBatch,
} from '@/lib/point-cloud-octree-build';
import type {ParsedPointCloud} from '@/lib/point-cloud-parse';

function concatParts(parts: ArrayBuffer[]): ArrayBuffer {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const bytes = new Uint8Array(total);
  let cursor = 0;
  for (const part of parts) {
    bytes.set(new Uint8Array(part), cursor);
    cursor += part.byteLength;
  }
  return bytes.buffer;
}

/** Deterministic pseudo-random cloud spread across a cube. */
function syntheticSource(count: number): OctreeBuildSource {
  const x = new Float64Array(count);
  const y = new Float64Array(count);
  const z = new Float64Array(count);
  const r = new Uint16Array(count);
  const intensity = new Uint16Array(count);
  const classification = new Uint8Array(count);
  let seed = 42;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  for (let i = 0; i < count; i++) {
    x[i] = rand() * 100;
    y[i] = rand() * 50;
    z[i] = rand() * 20;
    r[i] = i % 256;
    intensity[i] = (i * 7) % 65536;
    classification[i] = i % 16;
  }
  const batch: PointBatch = {
    count,
    x,
    y,
    z,
    r,
    g: r,
    b: r,
    intensity,
    classification,
  };
  return {
    pointCount: count,
    min: [0, 0, 0],
    max: [100, 50, 20],
    scale: [0.001, 0.001, 0.001],
    offset: [0, 0, 0],
    dimensions: {rgb: true, intensity: true, classification: true},

    batches: async function* () {
      yield batch;
    },
  };
}

async function decodeAll(result: OctreeBuildResult) {
  const file = concatParts(result.parts);
  const header = parseCvpoHeader(file.slice(0, CVPO_HEADER_SIZE));
  const index = cvpoOctreeIndex(
    header,
    file.slice(
      header.hierarchyOffset,
      header.hierarchyOffset + header.hierarchyByteSize
    )
  );
  const nodes = await Promise.all(
    index.loadedNodes().map(async entry => ({
      entry,
      points: await decodeNodeChunk(
        file.slice(entry.offset, entry.offset + entry.byteSize),
        entry.pointCount,
        header.dimensions
      ),
    }))
  );
  return {header, index, nodes};
}

describe('buildCvpo', () => {
  it('keeps every point in exactly one node', async () => {
    const result = await buildCvpo(syntheticSource(2000), {
      leafTargetPoints: 256,
      gridResolution: 8,
    });
    const {header, nodes} = await decodeAll(result);
    expect(header.pointCount).toBe(2000);
    const total = nodes.reduce((sum, n) => sum + n.entry.pointCount, 0);
    expect(total).toBe(2000);
    const seen = new Set<number>();
    for (const node of nodes) {
      for (const idx of node.points.origIndex!) {
        expect(seen.has(idx)).toBe(false);
        seen.add(idx);
      }
    }
    expect(seen.size).toBe(2000);
  });

  it('creates a root and a parent for every deeper node', async () => {
    const result = await buildCvpo(syntheticSource(2000), {
      leafTargetPoints: 128,
      gridResolution: 4,
    });
    const {index} = await decodeAll(result);
    const keys = new Set(
      index.loadedNodes().map(n => `${n.key.level}-${n.key.x}-${n.key.y}-${n.key.z}`)
    );
    expect(keys.has('0-0-0-0')).toBe(true);
    for (const node of index.loadedNodes()) {
      if (node.key.level === 0) {
        continue;
      }
      const parent = `${node.key.level - 1}-${node.key.x >> 1}-${node.key.y >> 1}-${
        node.key.z >> 1
      }`;
      expect(keys.has(parent)).toBe(true);
    }
  });

  it('keeps node points inside their recentered bounds', async () => {
    const result = await buildCvpo(syntheticSource(1000), {
      leafTargetPoints: 128,
      gridResolution: 8,
    });
    const {header, index, nodes} = await decodeAll(result);
    for (const node of nodes) {
      const bounds = index.recenteredBounds(node.entry.key);
      const positions = nodePositionsFloat32(node.points, header);
      for (let i = 0; i < node.points.count; i++) {
        // Tolerance covers quantization rounding at cell borders.
        for (let axis = 0; axis < 3; axis++) {
          expect(positions[i * 3 + axis]).toBeGreaterThanOrEqual(
            bounds.min[axis] - 0.01
          );
          expect(positions[i * 3 + axis]).toBeLessThanOrEqual(bounds.max[axis] + 0.01);
        }
      }
    }
  });

  it('collapses tiny clouds into a single root node', async () => {
    const result = await buildCvpo(syntheticSource(50), {leafTargetPoints: 1000});
    const {index} = await decodeAll(result);
    expect(index.loadedNodes()).toHaveLength(1);
    expect(index.loadedNodes()[0].key).toEqual({level: 0, x: 0, y: 0, z: 0});
    expect(index.loadedNodes()[0].pointCount).toBe(50);
  });

  it('reports progress through the stages', async () => {
    const stages = new Set<string>();
    await buildCvpo(syntheticSource(500), {
      leafTargetPoints: 64,
      onProgress: stage => stages.add(stage),
    });
    expect(stages.has('read')).toBe(true);
    expect(stages.has('build')).toBe(true);
    expect(stages.has('encode')).toBe(true);
  });
});

/** Minimal LAS 1.2 PDRF 2 (xyz + rgb) fixture. */
function buildLasFixture(points: Array<[number, number, number]>): ArrayBuffer {
  const headerSize = 227;
  const recordLen = 26;
  const buffer = new ArrayBuffer(headerSize + points.length * recordLen);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  bytes[0] = 0x4c;
  bytes[1] = 0x41;
  bytes[2] = 0x53;
  bytes[3] = 0x46;
  view.setUint8(24, 1);
  view.setUint8(25, 2);
  view.setUint32(96, headerSize, true);
  view.setUint8(104, 2); // PDRF 2
  view.setUint16(105, recordLen, true);
  view.setUint32(107, points.length, true);
  const scale = 0.01;
  for (let axis = 0; axis < 3; axis++) {
    view.setFloat64(131 + axis * 8, scale, true);
    view.setFloat64(155 + axis * 8, 0, true);
  }
  const mins = [Infinity, Infinity, Infinity];
  const maxs = [-Infinity, -Infinity, -Infinity];
  for (const p of points) {
    for (let axis = 0; axis < 3; axis++) {
      mins[axis] = Math.min(mins[axis], p[axis]);
      maxs[axis] = Math.max(maxs[axis], p[axis]);
    }
  }
  for (let axis = 0; axis < 3; axis++) {
    view.setFloat64(179 + axis * 16, maxs[axis], true);
    view.setFloat64(187 + axis * 16, mins[axis], true);
  }
  points.forEach((p, i) => {
    const base = headerSize + i * recordLen;
    view.setInt32(base, Math.round(p[0] / scale), true);
    view.setInt32(base + 4, Math.round(p[1] / scale), true);
    view.setInt32(base + 8, Math.round(p[2] / scale), true);
    view.setUint16(base + 12, i * 100, true); // intensity
    view.setUint8(base + 15, i % 4); // classification
    view.setUint16(base + 20, 30000, true); // r (16-bit range)
    view.setUint16(base + 22, 20000, true);
    view.setUint16(base + 24, 10000, true);
  });
  return buffer;
}

describe('lasSource', () => {
  it('streams record batches with the file quantization basis', async () => {
    const fixture = buildLasFixture([
      [1.23, 4.56, 7.89],
      [10, 20, 30],
      [-5, 0, 2.5],
    ]);
    const source = await lasSource(bufferInput(fixture));
    expect(source.pointCount).toBe(3);
    expect(source.scale).toEqual([0.01, 0.01, 0.01]);
    expect(source.dimensions).toEqual({
      rgb: true,
      intensity: true,
      classification: true,
    });
    expect(source.min).toEqual([-5, 0, 2.5]);
    expect(source.max).toEqual([10, 20, 30]);
    const batches = [];
    for await (const batch of source.batches()) {
      batches.push(batch);
    }
    expect(batches).toHaveLength(1);
    const batch = batches[0];
    expect(batch.count).toBe(3);
    expect(batch.x[0]).toBeCloseTo(1.23, 6);
    expect(batch.y[1]).toBeCloseTo(20, 6);
    expect(batch.z[2]).toBeCloseTo(2.5, 6);
    expect(batch.r![0]).toBe(30000);
    expect(batch.intensity![1]).toBe(100);
    expect(batch.classification![2]).toBe(2);
  });

  it('builds a CVPO whose coordinates round-trip the LAS grid exactly', async () => {
    const fixture = buildLasFixture([
      [1.23, 4.56, 7.89],
      [10, 20, 30],
    ]);
    const source = await lasSource(bufferInput(fixture));
    const result = await buildCvpo(source);
    const {nodes} = await decodeAll(result);
    const all = nodes.flatMap(n =>
      [...n.points.origIndex!].map((orig, i) => ({orig, x: n.points.x[i]}))
    );
    all.sort((a, b) => a.orig - b.orig);
    // Quantized ints equal the original record ints (scale 0.01).
    expect(all.map(p => p.x)).toEqual([123, 1000]);
  });
});

describe('parsedCloudSource', () => {
  it('derives bounds and normalizes colors from a parsed cloud', async () => {
    const parsed: ParsedPointCloud = {
      positions: new Float32Array([0, 0, 0, 1, 2, 3, -1, -2, -3]),
      colors: new Float32Array([1, 0.5, 0, 0, 1, 0.25, 0.1, 0.2, 0.3]),
      intensity: new Float32Array([0, 100, 65535]),
      classification: new Int32Array([1, 300, -5]),
      count: 3,
    };
    const source = parsedCloudSource(parsed);
    expect(source.min).toEqual([-1, -2, -3]);
    expect(source.max).toEqual([1, 2, 3]);
    const batches = [];
    for await (const batch of source.batches()) {
      batches.push(batch);
    }
    const batch = batches[0];
    expect(batch.r![0]).toBe(255);
    expect(batch.g![0]).toBe(128);
    expect(batch.classification![1]).toBe(255); // clamped
    expect(batch.classification![2]).toBe(0); // clamped
    const result = await buildCvpo(source);
    const header: CvpoHeader = result.header;
    expect(header.pointCount).toBe(3);
    expect(header.dimensions.rgb).toBe(true);
  });
});
