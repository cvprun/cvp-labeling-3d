// Browser-side octree (CVPO) builder for streaming point-cloud LOD.
//
// Turns a point source — a LAS file read in slices, a sequentially decoded
// LAZ buffer, or an already-parsed cloud (PLY/PCD/npy/...) — into the CVPO
// derivative: points are quantized onto an int32 grid, bucketed into octree
// leaf nodes, then representative points are promoted bottom-up so every
// ancestor level gives a coarse cover of the cloud (COPC semantics: each
// point lives in exactly one node). Runs in a Web Worker at upload time; the
// original file remains the editing ground truth.
//
// Memory model: the source is streamed (never fully resident for .las), but
// the quantized bucket columns are — roughly 19–25 bytes per point.

import {
  assembleCvpoParts,
  quantize,
  type CvpoDimensions,
  type CvpoHeader,
  type CvpoNodeChunk,
  type CvpoNodePoints,
  encodeNodeChunk,
} from '@/lib/point-cloud-cvpo';
import {lasRgbOffset, parseLasHeader, type LasHeader} from '@/lib/point-cloud-las';
import type {ParsedPointCloud} from '@/lib/point-cloud-parse';

/** One streamed batch of points in world coordinates. */
export interface PointBatch {
  count: number;
  x: Float64Array;
  y: Float64Array;
  z: Float64Array;
  /** Raw LAS-style RGB (0..65535 or 0..255; normalized at encode time). */
  r?: Uint16Array;
  g?: Uint16Array;
  b?: Uint16Array;
  intensity?: Uint16Array;
  classification?: Uint8Array;
}

/** Optional per-point attributes a source can carry (origIndex is implicit). */
export interface SourceDimensions {
  rgb: boolean;
  intensity: boolean;
  classification: boolean;
}

/** A point stream with known count, bounds, and quantization basis. */
export interface OctreeBuildSource {
  pointCount: number;
  min: [number, number, number];
  max: [number, number, number];
  /** Quantization basis; LAS sources reuse the file's own scale/offset so
   * coordinates round-trip exactly. */
  scale: [number, number, number];
  offset: [number, number, number];
  dimensions: SourceDimensions;
  batches(): AsyncGenerator<PointBatch>;
}

export type OctreeBuildStage = 'read' | 'build' | 'encode';

export interface OctreeBuildOptions {
  /** Per-node sampling grid resolution (voxels per axis). */
  gridResolution?: number;
  /** Target point count per leaf node, drives the leaf level choice. */
  leafTargetPoints?: number;
  /** Maximum octree depth. */
  maxLevel?: number;
  onProgress?: (stage: OctreeBuildStage, fraction: number) => void;
}

export interface OctreeBuildResult {
  header: CvpoHeader;
  /** Ordered CVPO file parts (header, hierarchy, chunks) for Blob assembly. */
  parts: ArrayBuffer[];
  nodeCount: number;
  byteLength: number;
}

const DEFAULT_GRID_RESOLUTION = 128;
// Small enough that even a ~100K-point cloud gets three levels (root, 8, 64),
// so zooming steps through several densities instead of jumping from the root
// straight to everything.
const DEFAULT_LEAF_TARGET = 8192;
const DEFAULT_MAX_LEVEL = 8;

/** Growable columnar store for one octree node's points. */
class NodeBucket {
  count = 0;
  x: Int32Array;
  y: Int32Array;
  z: Int32Array;
  r?: Uint16Array;
  g?: Uint16Array;
  b?: Uint16Array;
  intensity?: Uint16Array;
  classification?: Uint8Array;
  origIndex: Uint32Array;

  constructor(dims: SourceDimensions, capacity = 1024) {
    this.x = new Int32Array(capacity);
    this.y = new Int32Array(capacity);
    this.z = new Int32Array(capacity);
    if (dims.rgb) {
      this.r = new Uint16Array(capacity);
      this.g = new Uint16Array(capacity);
      this.b = new Uint16Array(capacity);
    }
    if (dims.intensity) {
      this.intensity = new Uint16Array(capacity);
    }
    if (dims.classification) {
      this.classification = new Uint8Array(capacity);
    }
    this.origIndex = new Uint32Array(capacity);
  }

  private grow(): void {
    const next = this.x.length * 2;
    const copy = <T extends Int32Array | Uint16Array | Uint32Array | Uint8Array>(
      arr: T,
      make: (n: number) => T
    ): T => {
      const out = make(next);
      out.set(arr as never);
      return out;
    };
    this.x = copy(this.x, n => new Int32Array(n));
    this.y = copy(this.y, n => new Int32Array(n));
    this.z = copy(this.z, n => new Int32Array(n));
    if (this.r) this.r = copy(this.r, n => new Uint16Array(n));
    if (this.g) this.g = copy(this.g, n => new Uint16Array(n));
    if (this.b) this.b = copy(this.b, n => new Uint16Array(n));
    if (this.intensity) this.intensity = copy(this.intensity, n => new Uint16Array(n));
    if (this.classification) {
      this.classification = copy(this.classification, n => new Uint8Array(n));
    }
    this.origIndex = copy(this.origIndex, n => new Uint32Array(n));
  }

  push(
    qx: number,
    qy: number,
    qz: number,
    origIndex: number,
    batch: PointBatch,
    i: number
  ): void {
    if (this.count === this.x.length) {
      this.grow();
    }
    const at = this.count++;
    this.x[at] = qx;
    this.y[at] = qy;
    this.z[at] = qz;
    if (this.r) {
      this.r[at] = batch.r ? batch.r[i] : 0;
      this.g![at] = batch.g ? batch.g[i] : 0;
      this.b![at] = batch.b ? batch.b[i] : 0;
    }
    if (this.intensity) {
      this.intensity[at] = batch.intensity ? batch.intensity[i] : 0;
    }
    if (this.classification) {
      this.classification[at] = batch.classification ? batch.classification[i] : 0;
    }
    this.origIndex[at] = origIndex;
  }

  /** Move the point at `i` from `other` into this bucket. */
  take(other: NodeBucket, i: number): void {
    if (this.count === this.x.length) {
      this.grow();
    }
    const at = this.count++;
    this.x[at] = other.x[i];
    this.y[at] = other.y[i];
    this.z[at] = other.z[i];
    if (this.r) {
      this.r[at] = other.r![i];
      this.g![at] = other.g![i];
      this.b![at] = other.b![i];
    }
    if (this.intensity) {
      this.intensity[at] = other.intensity![i];
    }
    if (this.classification) {
      this.classification[at] = other.classification![i];
    }
    this.origIndex[at] = other.origIndex[i];
  }

  /** Drop the points whose `removed[i]` flag is set, compacting in place. */
  compact(removed: Uint8Array): void {
    let write = 0;
    for (let i = 0; i < this.count; i++) {
      if (removed[i]) {
        continue;
      }
      if (write !== i) {
        this.x[write] = this.x[i];
        this.y[write] = this.y[i];
        this.z[write] = this.z[i];
        if (this.r) {
          this.r[write] = this.r[i];
          this.g![write] = this.g![i];
          this.b![write] = this.b![i];
        }
        if (this.intensity) {
          this.intensity[write] = this.intensity[i];
        }
        if (this.classification) {
          this.classification[write] = this.classification[i];
        }
        this.origIndex[write] = this.origIndex[i];
      }
      write++;
    }
    this.count = write;
  }

  /** Snapshot into encode-ready columns, normalizing RGB to 8-bit. */
  toPoints(rgbDivisor: number): CvpoNodePoints {
    const n = this.count;
    const points: CvpoNodePoints = {
      count: n,
      x: this.x.slice(0, n),
      y: this.y.slice(0, n),
      z: this.z.slice(0, n),
      origIndex: this.origIndex.slice(0, n),
    };
    if (this.r) {
      const r = new Uint8Array(n);
      const g = new Uint8Array(n);
      const b = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        r[i] = Math.min(255, Math.round(this.r[i] / rgbDivisor));
        g[i] = Math.min(255, Math.round(this.g![i] / rgbDivisor));
        b[i] = Math.min(255, Math.round(this.b![i] / rgbDivisor));
      }
      points.r = r;
      points.g = g;
      points.b = b;
    }
    if (this.intensity) {
      points.intensity = this.intensity.slice(0, n);
    }
    if (this.classification) {
      points.classification = this.classification.slice(0, n);
    }
    return points;
  }
}

function bucketKey(level: number, x: number, y: number, z: number): string {
  return `${level}-${x}-${y}-${z}`;
}

/**
 * Build the CVPO octree from a point source. See the module comment for the
 * algorithm; the result parts are ready for `new Blob(parts)` upload.
 */
export async function buildCvpo(
  source: OctreeBuildSource,
  options: OctreeBuildOptions = {}
): Promise<OctreeBuildResult> {
  const grid = options.gridResolution ?? DEFAULT_GRID_RESOLUTION;
  const leafTarget = options.leafTargetPoints ?? DEFAULT_LEAF_TARGET;
  const maxLevel = options.maxLevel ?? DEFAULT_MAX_LEVEL;
  const onProgress = options.onProgress;

  // Octree cube: centered on the bounds, edge = the largest extent (cubic so
  // node voxels stay isotropic), padded a hair so max-edge points stay inside.
  const extent = [
    source.max[0] - source.min[0],
    source.max[1] - source.min[1],
    source.max[2] - source.min[2],
  ];
  const span = Math.max(extent[0], extent[1], extent[2], 1e-6) * (1 + 1e-9);
  const halfSize = span / 2;
  const center: [number, number, number] = [
    (source.min[0] + source.max[0]) / 2,
    (source.min[1] + source.max[1]) / 2,
    (source.min[2] + source.max[2]) / 2,
  ];
  const cubeMin = [center[0] - halfSize, center[1] - halfSize, center[2] - halfSize];

  const leafLevel = Math.max(
    0,
    Math.min(
      maxLevel,
      Math.ceil(Math.log(Math.max(1, source.pointCount / leafTarget)) / Math.log(8))
    )
  );
  const leafCells = 2 ** leafLevel;
  const leafSize = span / leafCells;

  // Pass: stream batches into leaf buckets (quantized coordinates).
  const buckets = new Map<string, NodeBucket>();
  const [sx, sy, sz] = source.scale;
  const [ox, oy, oz] = source.offset;
  let origIndex = 0;
  let rgbMax = 0;
  const cellOf = (value: number, axisMin: number): number => {
    const cell = Math.floor((value - axisMin) / leafSize);
    return Math.max(0, Math.min(leafCells - 1, cell));
  };
  for await (const batch of source.batches()) {
    for (let i = 0; i < batch.count; i++) {
      const wx = batch.x[i];
      const wy = batch.y[i];
      const wz = batch.z[i];
      const cx = cellOf(wx, cubeMin[0]);
      const cy = cellOf(wy, cubeMin[1]);
      const cz = cellOf(wz, cubeMin[2]);
      const key = bucketKey(leafLevel, cx, cy, cz);
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = new NodeBucket(source.dimensions);
        buckets.set(key, bucket);
      }
      bucket.push(
        quantize(wx, sx, ox),
        quantize(wy, sy, oy),
        quantize(wz, sz, oz),
        origIndex++,
        batch,
        i
      );
      if (batch.r) {
        rgbMax = Math.max(rgbMax, batch.r[i], batch.g![i], batch.b![i]);
      }
    }
    onProgress?.('read', Math.min(1, origIndex / Math.max(1, source.pointCount)));
  }
  const totalPoints = origIndex;

  // Bottom-up promotion: for each level, move one representative point per
  // parent-grid voxel from the children up into the parent. The first point a
  // child offers always lands in an empty voxel, so every ancestor of a
  // non-empty node exists.
  const nodeSizeAt = (level: number): number => span / 2 ** level;
  for (let level = leafLevel; level > 0; level--) {
    const parentOccupancy = new Map<string, Set<number>>();
    const keysAtLevel = [...buckets.keys()]
      .filter(key => key.startsWith(`${level}-`))
      .sort();
    for (const key of keysAtLevel) {
      const bucket = buckets.get(key)!;
      const [, kx, ky, kz] = key.split('-').map(Number);
      const px = kx >> 1;
      const py = ky >> 1;
      const pz = kz >> 1;
      const parentKey = bucketKey(level - 1, px, py, pz);
      let parent = buckets.get(parentKey);
      if (!parent) {
        parent = new NodeBucket(source.dimensions);
        buckets.set(parentKey, parent);
      }
      let occupancy = parentOccupancy.get(parentKey);
      if (!occupancy) {
        occupancy = new Set<number>();
        parentOccupancy.set(parentKey, occupancy);
      }
      const parentSize = nodeSizeAt(level - 1);
      const voxel = parentSize / grid;
      const pMinX = cubeMin[0] + px * parentSize;
      const pMinY = cubeMin[1] + py * parentSize;
      const pMinZ = cubeMin[2] + pz * parentSize;
      const removed = new Uint8Array(bucket.count);
      let removedAny = false;
      for (let i = 0; i < bucket.count; i++) {
        const wx = bucket.x[i] * sx + ox;
        const wy = bucket.y[i] * sy + oy;
        const wz = bucket.z[i] * sz + oz;
        const vx = Math.max(0, Math.min(grid - 1, Math.floor((wx - pMinX) / voxel)));
        const vy = Math.max(0, Math.min(grid - 1, Math.floor((wy - pMinY) / voxel)));
        const vz = Math.max(0, Math.min(grid - 1, Math.floor((wz - pMinZ) / voxel)));
        const voxelId = (vx * grid + vy) * grid + vz;
        if (!occupancy.has(voxelId)) {
          occupancy.add(voxelId);
          parent.take(bucket, i);
          removed[i] = 1;
          removedAny = true;
        }
      }
      if (removedAny) {
        bucket.compact(removed);
      }
      if (bucket.count === 0) {
        buckets.delete(key);
      }
    }
    onProgress?.('build', (leafLevel - level + 1) / Math.max(1, leafLevel));
  }

  // Encode chunks breadth-first (root first) so streaming starts coarse.
  const rgbDivisor = rgbMax > 255 ? 257 : 1;
  const orderedKeys = [...buckets.keys()].sort((a, b) => {
    const pa = a.split('-').map(Number);
    const pb = b.split('-').map(Number);
    for (let i = 0; i < 4; i++) {
      if (pa[i] !== pb[i]) {
        return pa[i] - pb[i];
      }
    }
    return 0;
  });
  const dims: CvpoDimensions = {
    rgb: source.dimensions.rgb,
    intensity: source.dimensions.intensity,
    classification: source.dimensions.classification,
    origIndex: true,
  };
  const nodes: CvpoNodeChunk[] = [];
  let encoded = 0;
  for (const key of orderedKeys) {
    const bucket = buckets.get(key)!;
    const [level, x, y, z] = key.split('-').map(Number);
    const chunk = await encodeNodeChunk(bucket.toPoints(rgbDivisor), dims);
    nodes.push({entry: {key: {level, x, y, z}, pointCount: bucket.count}, chunk});
    buckets.delete(key);
    encoded++;
    onProgress?.('encode', encoded / orderedKeys.length);
  }

  const header: Omit<
    CvpoHeader,
    'nodeCount' | 'hierarchyOffset' | 'hierarchyByteSize'
  > = {
    version: 1,
    dimensions: dims,
    scale: source.scale,
    offset: source.offset,
    min: source.min,
    max: source.max,
    center,
    halfSize,
    spacing: span / grid,
    pointCount: totalPoints,
  };
  const parts = assembleCvpoParts(header, nodes);
  const byteLength = parts.reduce((sum, part) => sum + part.byteLength, 0);
  return {
    header: {
      ...header,
      nodeCount: nodes.length,
      hierarchyOffset: parts[0].byteLength,
      hierarchyByteSize: parts[1].byteLength,
    },
    parts,
    nodeCount: nodes.length,
    byteLength,
  };
}

// ---------------------------------------------------------------------------
// Point sources
// ---------------------------------------------------------------------------

/** Random-access byte source (a File in the browser, a buffer in tests). */
export interface RandomAccessInput {
  size: number;
  read(offset: number, length: number): Promise<ArrayBuffer>;
}

/** Wrap a File/Blob — `slice()` is disk-backed, so reads stay out-of-core. */
export function blobInput(blob: Blob): RandomAccessInput {
  return {
    size: blob.size,
    read: (offset, length) => blob.slice(offset, offset + length).arrayBuffer(),
  };
}

/** Wrap an in-memory buffer (tests, already-downloaded originals). */
export function bufferInput(buffer: ArrayBuffer): RandomAccessInput {
  return {
    size: buffer.byteLength,
    read: (offset, length) =>
      Promise.resolve(
        buffer.slice(offset, Math.min(buffer.byteLength, offset + length))
      ),
  };
}

const LAS_READ_CHUNK_BYTES = 4 * 1024 * 1024;

/** Decode a run of raw LAS point records into a world-coordinate batch. */
export function decodeLasBatch(
  records: Uint8Array,
  header: LasHeader,
  count: number
): PointBatch {
  const len = header.pointDataRecordLength;
  const view = new DataView(records.buffer, records.byteOffset, records.byteLength);
  const [sx, sy, sz] = header.scale;
  const [ox, oy, oz] = header.offset;
  const rgbOffset = lasRgbOffset(header.pointDataFormat);
  const hasRgb = rgbOffset !== undefined && len >= rgbOffset + 6;
  const clsOffset = header.pointDataFormat <= 5 ? 15 : 16;
  const batch: PointBatch = {
    count,
    x: new Float64Array(count),
    y: new Float64Array(count),
    z: new Float64Array(count),
    intensity: new Uint16Array(count),
    classification: new Uint8Array(count),
  };
  if (hasRgb) {
    batch.r = new Uint16Array(count);
    batch.g = new Uint16Array(count);
    batch.b = new Uint16Array(count);
  }
  for (let i = 0; i < count; i++) {
    const base = i * len;
    batch.x[i] = view.getInt32(base, true) * sx + ox;
    batch.y[i] = view.getInt32(base + 4, true) * sy + oy;
    batch.z[i] = view.getInt32(base + 8, true) * sz + oz;
    batch.intensity![i] = view.getUint16(base + 12, true);
    batch.classification![i] =
      header.pointDataFormat <= 5
        ? view.getUint8(base + clsOffset) & 0x1f
        : view.getUint8(base + clsOffset);
    if (hasRgb) {
      batch.r![i] = view.getUint16(base + rgbOffset!, true);
      batch.g![i] = view.getUint16(base + rgbOffset! + 2, true);
      batch.b![i] = view.getUint16(base + rgbOffset! + 4, true);
    }
  }
  return batch;
}

async function lasBounds(
  input: RandomAccessInput,
  header: LasHeader
): Promise<{min: [number, number, number]; max: [number, number, number]}> {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for await (const batch of lasBatches(input, header)) {
    for (let i = 0; i < batch.count; i++) {
      min[0] = Math.min(min[0], batch.x[i]);
      min[1] = Math.min(min[1], batch.y[i]);
      min[2] = Math.min(min[2], batch.z[i]);
      max[0] = Math.max(max[0], batch.x[i]);
      max[1] = Math.max(max[1], batch.y[i]);
      max[2] = Math.max(max[2], batch.z[i]);
    }
  }
  return {min, max};
}

async function* lasBatches(
  input: RandomAccessInput,
  header: LasHeader
): AsyncGenerator<PointBatch> {
  const len = header.pointDataRecordLength;
  const perBatch = Math.max(1, Math.floor(LAS_READ_CHUNK_BYTES / len));
  let remaining = Math.min(
    header.pointCount,
    Math.floor((input.size - header.pointDataOffset) / len)
  );
  let offset = header.pointDataOffset;
  while (remaining > 0) {
    const count = Math.min(perBatch, remaining);
    const bytes = await input.read(offset, count * len);
    yield decodeLasBatch(new Uint8Array(bytes), header, count);
    offset += count * len;
    remaining -= count;
  }
}

/**
 * Streaming source over an uncompressed .las input. The file's own
 * scale/offset become the quantization basis, so CVPO coordinates equal the
 * original integer coordinates exactly.
 */
export async function lasSource(input: RandomAccessInput): Promise<OctreeBuildSource> {
  const head = await input.read(0, Math.min(input.size, 1024));
  const header = parseLasHeader(head);
  if (header.isCompressed) {
    throw new Error('lasSource expects uncompressed LAS; use lazSource');
  }
  const view = new DataView(head);
  // Header stores max/min interleaved from byte 179: maxX minX maxY minY ...
  let min: [number, number, number] = header.min;
  let max: [number, number, number] = [
    view.getFloat64(179, true),
    view.getFloat64(195, true),
    view.getFloat64(211, true),
  ];
  const degenerate =
    !Number.isFinite(min[0] + min[1] + min[2] + max[0] + max[1] + max[2]) ||
    (min[0] === max[0] && min[1] === max[1] && min[2] === max[2]);
  if (degenerate) {
    const scanned = await lasBounds(input, header);
    min = scanned.min;
    max = scanned.max;
  }
  const rgbOffset = lasRgbOffset(header.pointDataFormat);
  return {
    pointCount: Math.min(
      header.pointCount,
      Math.floor((input.size - header.pointDataOffset) / header.pointDataRecordLength)
    ),
    min,
    max,
    scale: header.scale,
    offset: header.offset,
    dimensions: {
      rgb: rgbOffset !== undefined && header.pointDataRecordLength >= rgbOffset + 6,
      intensity: true,
      classification: true,
    },
    batches: () => lasBatches(input, header),
  };
}

const LAZ_BATCH_POINTS = 65536;

/**
 * Source over a compressed .laz buffer. laz-perf needs the whole file in wasm
 * memory, but decoded records stream out batch-by-batch and are never fully
 * materialized.
 */
export async function lazSource(data: ArrayBuffer): Promise<OctreeBuildSource> {
  const header = parseLasHeader(data);
  const [{createLazPerf}, wasmUrl] = await Promise.all([
    import('laz-perf/lib/web'),
    import('laz-perf/lib/web/laz-perf.wasm?url').then(m => m.default),
  ]);
  const lp = await createLazPerf({locateFile: () => wasmUrl});
  const view = new DataView(data);
  const max: [number, number, number] = [
    view.getFloat64(179, true),
    view.getFloat64(195, true),
    view.getFloat64(211, true),
  ];
  const rgbOffset = lasRgbOffset(header.pointDataFormat);
  async function* batches(): AsyncGenerator<PointBatch> {
    const laszip = new lp.LASZip();
    const filePtr = lp._malloc(data.byteLength);
    const pointPtr = lp._malloc(header.pointDataRecordLength);
    try {
      lp.HEAPU8.set(new Uint8Array(data), filePtr);
      laszip.open(filePtr, data.byteLength);
      const count = laszip.getCount();
      const len = header.pointDataRecordLength;
      let done = 0;
      while (done < count) {
        const n = Math.min(LAZ_BATCH_POINTS, count - done);
        const records = new Uint8Array(n * len);
        for (let i = 0; i < n; i++) {
          laszip.getPoint(pointPtr);
          records.set(lp.HEAPU8.subarray(pointPtr, pointPtr + len), i * len);
        }
        yield decodeLasBatch(records, header, n);
        done += n;
      }
    } finally {
      lp._free(pointPtr);
      lp._free(filePtr);
      laszip.delete();
    }
  }
  return {
    pointCount: header.pointCount,
    min: header.min,
    max,
    scale: header.scale,
    offset: header.offset,
    dimensions: {
      rgb: rgbOffset !== undefined && header.pointDataRecordLength >= rgbOffset + 6,
      intensity: true,
      classification: true,
    },
    batches,
  };
}

const PARSED_BATCH_POINTS = 1 << 20;

/**
 * Source over an already-parsed cloud (PLY/PCD/npy/ascii...). Bounds are
 * scanned from the arrays; a uniform derived scale quantizes float positions.
 */
export function parsedCloudSource(parsed: ParsedPointCloud): OctreeBuildSource {
  const {positions, count} = parsed;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    for (let axis = 0; axis < 3; axis++) {
      const v = positions[i * 3 + axis];
      if (v < min[axis]) {
        min[axis] = v;
      }
      if (v > max[axis]) {
        max[axis] = v;
      }
    }
  }
  if (count === 0) {
    throw new Error('Point cloud contains no points');
  }
  const extent = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 1e-6);
  // int32 grid over the extent with generous headroom.
  const scaleValue = extent / 2 ** 30;
  const scale: [number, number, number] = [scaleValue, scaleValue, scaleValue];
  const offset: [number, number, number] = [min[0], min[1], min[2]];
  let intensityMax = 0;
  if (parsed.intensity) {
    for (let i = 0; i < count; i++) {
      intensityMax = Math.max(intensityMax, parsed.intensity[i]);
    }
  }
  const intensityScale = intensityMax > 65535 ? 65535 / intensityMax : 1;
  async function* batches(): AsyncGenerator<PointBatch> {
    for (let start = 0; start < count; start += PARSED_BATCH_POINTS) {
      const n = Math.min(PARSED_BATCH_POINTS, count - start);
      const batch: PointBatch = {
        count: n,
        x: new Float64Array(n),
        y: new Float64Array(n),
        z: new Float64Array(n),
      };
      for (let i = 0; i < n; i++) {
        batch.x[i] = positions[(start + i) * 3];
        batch.y[i] = positions[(start + i) * 3 + 1];
        batch.z[i] = positions[(start + i) * 3 + 2];
      }
      if (parsed.colors) {
        batch.r = new Uint16Array(n);
        batch.g = new Uint16Array(n);
        batch.b = new Uint16Array(n);
        for (let i = 0; i < n; i++) {
          batch.r[i] = Math.max(
            0,
            Math.min(255, Math.round(parsed.colors[(start + i) * 3] * 255))
          );
          batch.g[i] = Math.max(
            0,
            Math.min(255, Math.round(parsed.colors[(start + i) * 3 + 1] * 255))
          );
          batch.b[i] = Math.max(
            0,
            Math.min(255, Math.round(parsed.colors[(start + i) * 3 + 2] * 255))
          );
        }
      }
      if (parsed.intensity) {
        batch.intensity = new Uint16Array(n);
        for (let i = 0; i < n; i++) {
          batch.intensity[i] = Math.max(
            0,
            Math.min(65535, Math.round(parsed.intensity[start + i] * intensityScale))
          );
        }
      }
      if (parsed.classification) {
        batch.classification = new Uint8Array(n);
        for (let i = 0; i < n; i++) {
          batch.classification[i] = Math.max(
            0,
            Math.min(255, parsed.classification[start + i])
          );
        }
      }
      yield batch;
    }
  }
  return {
    pointCount: count,
    min,
    max,
    scale,
    offset,
    dimensions: {
      rgb: !!parsed.colors,
      intensity: !!parsed.intensity,
      classification: !!parsed.classification,
    },
    batches,
  };
}
