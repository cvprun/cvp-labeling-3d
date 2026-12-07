// LAS point cloud format support: header parsing and point-record decoding
// shared by the uncompressed (.las) path and the laz-perf-decompressed (.laz)
// path. Framework-free so header/record logic stays unit-testable; the wasm
// decompressor is loaded lazily from point-cloud-load.

import type {ParsedPointCloud} from '@/lib/point-cloud-parse';

export interface LasHeader {
  versionMajor: number;
  versionMinor: number;
  /** Byte offset of the first point record. */
  pointDataOffset: number;
  /** Point record format with the LAZ compression bits masked off. */
  pointDataFormat: number;
  pointDataRecordLength: number;
  pointCount: number;
  scale: [number, number, number];
  offset: [number, number, number];
  /** Bounding box minimum corner (used to re-center huge georeferenced coords). */
  min: [number, number, number];
  /** True when the point data is LAZ-compressed (laszip sets format bit 7). */
  isCompressed: boolean;
}

/** RGB byte offset within a point record, per point data format (absent = no RGB). */
const RGB_OFFSET: Record<number, number> = {
  2: 20,
  3: 28,
  5: 28,
  7: 30,
  8: 30,
  10: 30,
};

/** RGB byte offset within a point record for `format`, or undefined when the
 * format carries no RGB. */
export function lasRgbOffset(format: number): number | undefined {
  return RGB_OFFSET[format];
}

export function parseLasHeader(buffer: ArrayBuffer): LasHeader {
  const view = new DataView(buffer);
  if (
    buffer.byteLength < 227 ||
    view.getUint8(0) !== 0x4c || // L
    view.getUint8(1) !== 0x41 || // A
    view.getUint8(2) !== 0x53 || // S
    view.getUint8(3) !== 0x46 // F
  ) {
    throw new Error('Not a LAS file (bad magic)');
  }
  const versionMajor = view.getUint8(24);
  const versionMinor = view.getUint8(25);
  const pointDataOffset = view.getUint32(96, true);
  const rawFormat = view.getUint8(104);
  const pointDataRecordLength = view.getUint16(105, true);
  let pointCount = view.getUint32(107, true);
  if (pointCount === 0 && versionMajor === 1 && versionMinor >= 4) {
    // LAS 1.4 moves the (64-bit) count; JS numbers are fine up to 2^53.
    pointCount = Number(view.getBigUint64(247, true));
  }
  const scale: [number, number, number] = [
    view.getFloat64(131, true),
    view.getFloat64(139, true),
    view.getFloat64(147, true),
  ];
  const offset: [number, number, number] = [
    view.getFloat64(155, true),
    view.getFloat64(163, true),
    view.getFloat64(171, true),
  ];
  // Header stores max/min interleaved: maxX minX maxY minY maxZ minZ.
  const min: [number, number, number] = [
    view.getFloat64(187, true),
    view.getFloat64(203, true),
    view.getFloat64(219, true),
  ];
  return {
    versionMajor,
    versionMinor,
    pointDataOffset,
    pointDataFormat: rawFormat & 0x3f,
    pointDataRecordLength,
    pointCount,
    scale,
    offset,
    min,
    isCompressed: (rawFormat & 0x80) !== 0,
  };
}

export interface ParsedLasCloud extends ParsedPointCloud {
  /** Per-point ASPRS classification codes (importable as labels). */
  classification: Int32Array | null;
}

/**
 * Decode tightly packed LAS point records into render-ready arrays.
 * Coordinates are re-centered on the header's bounding-box minimum so huge
 * georeferenced values survive the float32 conversion; the shift is
 * deterministic per file, keeping annotations self-consistent.
 */
export function decodeLasPointRecords(
  records: Uint8Array,
  header: LasHeader
): ParsedLasCloud {
  const len = header.pointDataRecordLength;
  const count = Math.min(header.pointCount, Math.floor(records.byteLength / len));
  if (count === 0) {
    throw new Error('LAS file contains no points');
  }
  const view = new DataView(records.buffer, records.byteOffset, records.byteLength);
  const positions = new Float32Array(count * 3);
  const intensity = new Float32Array(count);
  const classification = new Int32Array(count);
  const rgbOffset = RGB_OFFSET[header.pointDataFormat];
  const hasRgb = rgbOffset !== undefined && len >= rgbOffset + 6;
  const colors = hasRgb ? new Float32Array(count * 3) : null;
  const clsOffset = header.pointDataFormat <= 5 ? 15 : 16;
  const [sx, sy, sz] = header.scale;
  const [ox, oy, oz] = header.offset;
  const [mx, my, mz] = header.min;
  let anyIntensity = false;
  let rgbMax = 0;
  // Distinct codes, collected in the one pass we already make (a byte, so at
  // most 256 of them).
  const codes = new Set<number>();
  for (let i = 0; i < count; i++) {
    const base = i * len;
    positions[i * 3] = view.getInt32(base, true) * sx + ox - mx;
    positions[i * 3 + 1] = view.getInt32(base + 4, true) * sy + oy - my;
    positions[i * 3 + 2] = view.getInt32(base + 8, true) * sz + oz - mz;
    const inten = view.getUint16(base + 12, true);
    intensity[i] = inten;
    if (inten > 0) anyIntensity = true;
    classification[i] =
      header.pointDataFormat <= 5
        ? view.getUint8(base + clsOffset) & 0x1f // bits 5-7 are flags pre-1.4
        : view.getUint8(base + clsOffset);
    codes.add(classification[i]);
    if (colors) {
      const r = view.getUint16(base + rgbOffset!, true);
      const g = view.getUint16(base + rgbOffset! + 2, true);
      const b = view.getUint16(base + rgbOffset! + 4, true);
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;
      rgbMax = Math.max(rgbMax, r, g, b);
    }
  }
  if (colors && rgbMax > 0) {
    // LAS RGB is nominally 16-bit but many writers store 8-bit values.
    const div = rgbMax > 255 ? 65535 : 255;
    for (let i = 0; i < colors.length; i++) colors[i] /= div;
  }
  const anyClassification = classification.some(v => v !== 0);
  return {
    positions,
    colors,
    intensity: anyIntensity ? intensity : null,
    classification: anyClassification ? classification : null,
    // An all-zero column is not a label column, but saying nothing about it is
    // how "my file has labels and nothing happened" used to end.
    labelFields: anyClassification
      ? [
          {
            name: 'classification',
            values: classification,
            distinct: codes.size,
            kind: 'semantic' as const,
          },
        ]
      : [],
    labelFieldRejections: anyClassification
      ? []
      : [{name: 'classification', reason: 'allZero' as const}],
    count,
    origin: [mx, my, mz],
  };
}

/** Parse an uncompressed .las buffer (compressed files need laz-perf first). */
export function parseLas(buffer: ArrayBuffer): ParsedLasCloud {
  const header = parseLasHeader(buffer);
  if (header.isCompressed) {
    throw new Error('Compressed LAZ data must be decompressed with laz-perf');
  }
  const records = new Uint8Array(
    buffer,
    header.pointDataOffset,
    Math.min(
      buffer.byteLength - header.pointDataOffset,
      header.pointCount * header.pointDataRecordLength
    )
  );
  return decodeLasPointRecords(records, header);
}
