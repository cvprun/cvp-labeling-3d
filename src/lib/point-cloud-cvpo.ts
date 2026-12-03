// CVPO (CVP Octree) — the in-house octree derivative format for streaming
// point-cloud LOD, produced in the browser at upload time (no agent, no LAZ
// encoder wasm needed). Layout mirrors COPC (header + hierarchy + per-node
// chunks) so the existing `OctreeIndex`/`selectVisibleNodes` stack consumes it
// unchanged, but node chunks are deflate-raw compressed columnar arrays that
// native `CompressionStream`/`DecompressionStream` can encode and decode.
//
// File layout (little-endian):
//   [0..168)   fixed header (magic 'CVPO', version, dimension flags,
//              scale/offset quantization basis, bounds, octree cube, counts,
//              hierarchy byte range)
//   [hierarchyOffset..+hierarchyByteSize)
//              nodeCount × 32-byte entries, byte-identical to COPC hierarchy
//              entries (parsed with `parseHierarchyPage`)
//   chunks     per-node deflate-raw streams; decompressed content is columnar:
//              x,y,z int32 deltas, then optional rgb u8×3, intensity u16,
//              classification u8, origIndex u32 deltas — presence and order
//              fixed by the header dimension flags.
//
// The original sample file stays the editing/export ground truth; a CVPO file
// is a render-only sibling derivative (`metadata.octree`, format 'cvpo').

import {
  OctreeIndex,
  parseHierarchyPage,
  type CopcInfo,
  type HierarchyEntry,
} from '@/lib/point-cloud-copc';
import type {LasHeader} from '@/lib/point-cloud-las';

export const CVPO_MAGIC = 'CVPO';
export const CVPO_VERSION = 1;
export const CVPO_HEADER_SIZE = 168;
export const CVPO_HIERARCHY_ENTRY_SIZE = 32;

const FLAG_RGB = 1;
const FLAG_INTENSITY = 2;
const FLAG_CLASSIFICATION = 4;
const FLAG_ORIG_INDEX = 8;

/** Which optional per-point dimensions a CVPO file carries. */
export interface CvpoDimensions {
  rgb: boolean;
  intensity: boolean;
  classification: boolean;
  origIndex: boolean;
}

/** Parsed CVPO fixed header. */
export interface CvpoHeader {
  version: number;
  dimensions: CvpoDimensions;
  /** Quantization: world = int32 * scale + offset (per axis). */
  scale: [number, number, number];
  offset: [number, number, number];
  /** Tight world-space bounds of the cloud. */
  min: [number, number, number];
  max: [number, number, number];
  /** Octree root cube (COPC semantics: cube spans center ± halfSize). */
  center: [number, number, number];
  halfSize: number;
  /** Point spacing at the root level (world units). */
  spacing: number;
  pointCount: number;
  nodeCount: number;
  hierarchyOffset: number;
  hierarchyByteSize: number;
}

/** Columnar point buffers for one octree node (quantized int32 coordinates). */
export interface CvpoNodePoints {
  count: number;
  /** Quantized coordinates, one array per axis. */
  x: Int32Array;
  y: Int32Array;
  z: Int32Array;
  /** 0..255 per channel, present when `dimensions.rgb`. */
  r?: Uint8Array;
  g?: Uint8Array;
  b?: Uint8Array;
  /** Present when `dimensions.intensity`. */
  intensity?: Uint16Array;
  /** Present when `dimensions.classification`. */
  classification?: Uint8Array;
  /** Original read-order index per point, for edit remapping. */
  origIndex?: Uint32Array;
}

/** Quantize a world coordinate onto the int32 grid. */
export function quantize(value: number, scale: number, offset: number): number {
  return Math.round((value - offset) / scale);
}

function dimensionFlags(dimensions: CvpoDimensions): number {
  return (
    (dimensions.rgb ? FLAG_RGB : 0) |
    (dimensions.intensity ? FLAG_INTENSITY : 0) |
    (dimensions.classification ? FLAG_CLASSIFICATION : 0) |
    (dimensions.origIndex ? FLAG_ORIG_INDEX : 0)
  );
}

/** Bytes per decompressed point record given the dimension set. */
export function pointRecordBytes(dimensions: CvpoDimensions): number {
  let bytes = 12; // xyz int32
  if (dimensions.rgb) {
    bytes += 3;
  }
  if (dimensions.intensity) {
    bytes += 2;
  }
  if (dimensions.classification) {
    bytes += 1;
  }
  if (dimensions.origIndex) {
    bytes += 4;
  }
  return bytes;
}

/** Serialize the fixed header into a `CVPO_HEADER_SIZE`-byte buffer. */
export function serializeCvpoHeader(header: CvpoHeader): ArrayBuffer {
  const buffer = new ArrayBuffer(CVPO_HEADER_SIZE);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < 4; i++) {
    bytes[i] = CVPO_MAGIC.charCodeAt(i);
  }
  view.setUint16(4, header.version, true);
  view.setUint16(6, dimensionFlags(header.dimensions), true);
  for (let axis = 0; axis < 3; axis++) {
    view.setFloat64(8 + axis * 8, header.scale[axis], true);
    view.setFloat64(32 + axis * 8, header.offset[axis], true);
    view.setFloat64(56 + axis * 8, header.min[axis], true);
    view.setFloat64(80 + axis * 8, header.max[axis], true);
    view.setFloat64(104 + axis * 8, header.center[axis], true);
  }
  view.setFloat64(128, header.halfSize, true);
  view.setFloat64(136, header.spacing, true);
  view.setBigUint64(144, BigInt(header.pointCount), true);
  view.setUint32(152, header.nodeCount, true);
  view.setBigUint64(156, BigInt(header.hierarchyOffset), true);
  view.setUint32(164, header.hierarchyByteSize, true);
  return buffer;
}

/** Parse and validate the fixed header from the first 168 bytes of a file. */
export function parseCvpoHeader(buffer: ArrayBuffer): CvpoHeader {
  if (buffer.byteLength < CVPO_HEADER_SIZE) {
    throw new Error('Not a CVPO file (truncated header)');
  }
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < 4; i++) {
    if (bytes[i] !== CVPO_MAGIC.charCodeAt(i)) {
      throw new Error('Not a CVPO file (bad magic)');
    }
  }
  const view = new DataView(buffer);
  const version = view.getUint16(4, true);
  if (version !== CVPO_VERSION) {
    throw new Error(`Unsupported CVPO version ${version}`);
  }
  const flags = view.getUint16(6, true);
  const triple = (base: number): [number, number, number] => [
    view.getFloat64(base, true),
    view.getFloat64(base + 8, true),
    view.getFloat64(base + 16, true),
  ];
  return {
    version,
    dimensions: {
      rgb: (flags & FLAG_RGB) !== 0,
      intensity: (flags & FLAG_INTENSITY) !== 0,
      classification: (flags & FLAG_CLASSIFICATION) !== 0,
      origIndex: (flags & FLAG_ORIG_INDEX) !== 0,
    },
    scale: triple(8),
    offset: triple(32),
    min: triple(56),
    max: triple(80),
    center: triple(104),
    halfSize: view.getFloat64(128, true),
    spacing: view.getFloat64(136, true),
    pointCount: Number(view.getBigUint64(144, true)),
    nodeCount: view.getUint32(152, true),
    hierarchyOffset: Number(view.getBigUint64(156, true)),
    hierarchyByteSize: view.getUint32(164, true),
  };
}

/**
 * Serialize hierarchy entries in the COPC 32-byte layout so the existing
 * `parseHierarchyPage` reads them back verbatim.
 */
export function serializeHierarchy(entries: HierarchyEntry[]): ArrayBuffer {
  const buffer = new ArrayBuffer(entries.length * CVPO_HIERARCHY_ENTRY_SIZE);
  const view = new DataView(buffer);
  entries.forEach((entry, i) => {
    const base = i * CVPO_HIERARCHY_ENTRY_SIZE;
    view.setInt32(base, entry.key.level, true);
    view.setInt32(base + 4, entry.key.x, true);
    view.setInt32(base + 8, entry.key.y, true);
    view.setInt32(base + 12, entry.key.z, true);
    view.setBigUint64(base + 16, BigInt(entry.offset), true);
    view.setInt32(base + 24, entry.byteSize, true);
    view.setInt32(base + 28, entry.pointCount, true);
  });
  return buffer;
}

/** Delta-encode a column in place-safe copy (first value raw, then diffs). */
function deltaEncode(values: Int32Array | Uint32Array): Int32Array {
  const out = new Int32Array(values.length);
  let prev = 0;
  for (let i = 0; i < values.length; i++) {
    // Int32Array assignment wraps naturally, so u32 deltas round-trip too.
    out[i] = values[i] - prev;
    prev = values[i];
  }
  return out;
}

function deltaDecodeInt32(deltas: Int32Array): Int32Array {
  const out = new Int32Array(deltas.length);
  let acc = 0;
  for (let i = 0; i < deltas.length; i++) {
    acc = (acc + deltas[i]) | 0;
    out[i] = acc;
  }
  return out;
}

function deltaDecodeUint32(deltas: Int32Array): Uint32Array {
  const out = new Uint32Array(deltas.length);
  let acc = 0;
  for (let i = 0; i < deltas.length; i++) {
    acc = (acc + deltas[i]) >>> 0;
    out[i] = acc;
  }
  return out;
}

async function pipeThrough(
  data: Uint8Array,
  stream: CompressionStream | DecompressionStream
): Promise<Uint8Array> {
  // Drive the transform manually (write concurrently with reads) so it works
  // in every runtime — jsdom's Blob lacks `.stream()`.
  const writer = stream.writable.getWriter();
  // TypeScript 6 의 스트림은 ArrayBuffer 위의 뷰만 받는다.
  const writing = writer
    .write(data as Uint8Array<ArrayBuffer>)
    .then(() => writer.close());
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) {
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }
  await writing;
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return out;
}

/**
 * Encode one node's points into a deflate-raw chunk. Column order is fixed:
 * x/y/z deltas, rgb, intensity, classification, origIndex deltas.
 */
export async function encodeNodeChunk(
  points: CvpoNodePoints,
  dimensions: CvpoDimensions
): Promise<ArrayBuffer> {
  const n = points.count;
  const raw = new Uint8Array(n * pointRecordBytes(dimensions));
  let cursor = 0;
  const writeBytes = (bytes: Uint8Array) => {
    raw.set(bytes, cursor);
    cursor += bytes.byteLength;
  };
  writeBytes(new Uint8Array(deltaEncode(points.x).buffer));
  writeBytes(new Uint8Array(deltaEncode(points.y).buffer));
  writeBytes(new Uint8Array(deltaEncode(points.z).buffer));
  if (dimensions.rgb) {
    writeBytes(points.r ?? new Uint8Array(n));
    writeBytes(points.g ?? new Uint8Array(n));
    writeBytes(points.b ?? new Uint8Array(n));
  }
  if (dimensions.intensity) {
    const intensity = points.intensity ?? new Uint16Array(n);
    writeBytes(new Uint8Array(intensity.buffer, intensity.byteOffset, n * 2));
  }
  if (dimensions.classification) {
    writeBytes(points.classification ?? new Uint8Array(n));
  }
  if (dimensions.origIndex) {
    const origIndex = points.origIndex ?? new Uint32Array(n);
    writeBytes(new Uint8Array(deltaEncode(origIndex).buffer));
  }
  const compressed = await pipeThrough(raw, new CompressionStream('deflate-raw'));
  return compressed.buffer.slice(
    compressed.byteOffset,
    compressed.byteOffset + compressed.byteLength
  ) as ArrayBuffer;
}

/** Decode a deflate-raw node chunk back into columnar point buffers. */
export async function decodeNodeChunk(
  chunk: ArrayBuffer,
  pointCount: number,
  dimensions: CvpoDimensions
): Promise<CvpoNodePoints> {
  const raw = await pipeThrough(
    new Uint8Array(chunk),
    new DecompressionStream('deflate-raw')
  );
  const expected = pointCount * pointRecordBytes(dimensions);
  if (raw.byteLength !== expected) {
    throw new Error(
      `Corrupt CVPO chunk: expected ${expected} bytes, got ${raw.byteLength}`
    );
  }
  let cursor = 0;
  const readBytes = (length: number): Uint8Array => {
    const slice = raw.slice(cursor, cursor + length);
    cursor += length;
    return slice;
  };
  const readInt32Column = (): Int32Array =>
    new Int32Array(readBytes(pointCount * 4).buffer);
  const points: CvpoNodePoints = {
    count: pointCount,
    x: deltaDecodeInt32(readInt32Column()),
    y: deltaDecodeInt32(readInt32Column()),
    z: deltaDecodeInt32(readInt32Column()),
  };
  if (dimensions.rgb) {
    points.r = readBytes(pointCount);
    points.g = readBytes(pointCount);
    points.b = readBytes(pointCount);
  }
  if (dimensions.intensity) {
    points.intensity = new Uint16Array(readBytes(pointCount * 2).buffer);
  }
  if (dimensions.classification) {
    points.classification = readBytes(pointCount);
  }
  if (dimensions.origIndex) {
    points.origIndex = deltaDecodeUint32(readInt32Column());
  }
  return points;
}

/**
 * Dequantize decoded node coordinates into render-ready float32 positions,
 * shifted by the cloud minimum (matching the LAS decoder's re-centering so
 * LOD node bounds from `OctreeIndex.recenteredBounds` line up).
 */
export function nodePositionsFloat32(
  points: CvpoNodePoints,
  header: CvpoHeader
): Float32Array {
  const out = new Float32Array(points.count * 3);
  const [sx, sy, sz] = header.scale;
  const [ox, oy, oz] = header.offset;
  const [mx, my, mz] = header.min;
  for (let i = 0; i < points.count; i++) {
    out[i * 3] = points.x[i] * sx + ox - mx;
    out[i * 3 + 1] = points.y[i] * sy + oy - my;
    out[i * 3 + 2] = points.z[i] * sz + oz - mz;
  }
  return out;
}

/**
 * One built node ready for assembly: its key, compressed chunk, and count.
 * Offsets are assigned during `assembleCvpo`.
 */
export interface CvpoNodeChunk {
  entry: Omit<HierarchyEntry, 'offset' | 'byteSize'>;
  chunk: ArrayBuffer;
}

/**
 * Assemble a complete CVPO file as an ordered list of buffers (header,
 * hierarchy, then node chunks) — callers wrap them in a Blob for upload so no
 * single giant ArrayBuffer is ever materialized.
 */
export function assembleCvpoParts(
  header: Omit<CvpoHeader, 'nodeCount' | 'hierarchyOffset' | 'hierarchyByteSize'>,
  nodes: CvpoNodeChunk[]
): ArrayBuffer[] {
  const hierarchyOffset = CVPO_HEADER_SIZE;
  const hierarchyByteSize = nodes.length * CVPO_HIERARCHY_ENTRY_SIZE;
  let chunkOffset = hierarchyOffset + hierarchyByteSize;
  const entries: HierarchyEntry[] = nodes.map(node => {
    const entry: HierarchyEntry = {
      ...node.entry,
      offset: chunkOffset,
      byteSize: node.chunk.byteLength,
    };
    chunkOffset += node.chunk.byteLength;
    return entry;
  });
  const full: CvpoHeader = {
    ...header,
    nodeCount: nodes.length,
    hierarchyOffset,
    hierarchyByteSize,
  };
  return [
    serializeCvpoHeader(full),
    serializeHierarchy(entries),
    ...nodes.map(node => node.chunk),
  ];
}

/** `assembleCvpoParts` wrapped into an upload-ready Blob. */
export function assembleCvpo(
  header: Omit<CvpoHeader, 'nodeCount' | 'hierarchyOffset' | 'hierarchyByteSize'>,
  nodes: CvpoNodeChunk[]
): Blob {
  return new Blob(assembleCvpoParts(header, nodes));
}

/**
 * Build the existing COPC `OctreeIndex` from a CVPO header + hierarchy buffer
 * so `selectVisibleNodes` and the LOD renderer consume CVPO unchanged. CVPO
 * stores the whole hierarchy contiguously, so there are never pending child
 * pages.
 */
export function cvpoOctreeIndex(
  header: CvpoHeader,
  hierarchy: ArrayBuffer
): OctreeIndex {
  const lasHeader: LasHeader = {
    versionMajor: 1,
    versionMinor: 4,
    pointDataOffset: header.hierarchyOffset + header.hierarchyByteSize,
    pointDataFormat: 0,
    pointDataRecordLength: 0,
    pointCount: header.pointCount,
    scale: header.scale,
    offset: header.offset,
    min: header.min,
    isCompressed: false,
  };
  const info: CopcInfo = {
    center: header.center,
    halfSize: header.halfSize,
    spacing: header.spacing,
    rootHierOffset: header.hierarchyOffset,
    rootHierSize: header.hierarchyByteSize,
    gpsTimeRange: [0, 0],
  };
  const index = new OctreeIndex(lasHeader, info);
  index.addPage(parseHierarchyPage(hierarchy));
  return index;
}
