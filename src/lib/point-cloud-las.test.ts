import {describe, expect, it} from 'vitest';

import {parseLas, parseLasHeader} from '@/lib/point-cloud-las';

/**
 * Build a minimal LAS 1.2 buffer: 227-byte header + point format 3 records
 * (34 bytes: xyz int32, intensity u16, flags, classification, …, RGB u16×3).
 */
function makeLas(
  points: Array<{
    x: number;
    y: number;
    z: number;
    intensity?: number;
    classification?: number;
    rgb?: [number, number, number];
  }>,
  opts?: {scale?: number; offset?: [number, number, number]; compressed?: boolean}
): ArrayBuffer {
  const headerSize = 227;
  const recordLength = 34;
  const scale = opts?.scale ?? 0.001;
  const offset = opts?.offset ?? [0, 0, 0];
  const buf = new ArrayBuffer(headerSize + points.length * recordLength);
  const view = new DataView(buf);
  view.setUint8(0, 0x4c); // L
  view.setUint8(1, 0x41); // A
  view.setUint8(2, 0x53); // S
  view.setUint8(3, 0x46); // F
  view.setUint8(24, 1); // version major
  view.setUint8(25, 2); // version minor
  view.setUint16(94, headerSize, true); // header size
  view.setUint32(96, headerSize, true); // point data offset
  view.setUint8(104, 3 | (opts?.compressed ? 0x80 : 0)); // format 3
  view.setUint16(105, recordLength, true);
  view.setUint32(107, points.length, true);
  for (let a = 0; a < 3; a++) {
    view.setFloat64(131 + a * 8, scale, true);
    view.setFloat64(155 + a * 8, offset[a], true);
  }
  const xs = points.map(p => p.x);
  const ys = points.map(p => p.y);
  const zs = points.map(p => p.z);
  view.setFloat64(179, Math.max(...xs), true);
  view.setFloat64(187, Math.min(...xs), true);
  view.setFloat64(195, Math.max(...ys), true);
  view.setFloat64(203, Math.min(...ys), true);
  view.setFloat64(211, Math.max(...zs), true);
  view.setFloat64(219, Math.min(...zs), true);
  points.forEach((p, i) => {
    const base = headerSize + i * recordLength;
    view.setInt32(base, Math.round((p.x - offset[0]) / scale), true);
    view.setInt32(base + 4, Math.round((p.y - offset[1]) / scale), true);
    view.setInt32(base + 8, Math.round((p.z - offset[2]) / scale), true);
    view.setUint16(base + 12, p.intensity ?? 0, true);
    view.setUint8(base + 15, p.classification ?? 0);
    if (p.rgb) {
      view.setUint16(base + 28, p.rgb[0], true);
      view.setUint16(base + 30, p.rgb[1], true);
      view.setUint16(base + 32, p.rgb[2], true);
    }
  });
  return buf;
}

describe('parseLasHeader', () => {
  it('reads the core header fields', () => {
    const buf = makeLas([{x: 1, y: 2, z: 3}], {offset: [10, 20, 30]});
    const h = parseLasHeader(buf);
    expect(h.versionMajor).toBe(1);
    expect(h.versionMinor).toBe(2);
    expect(h.pointDataFormat).toBe(3);
    expect(h.pointCount).toBe(1);
    expect(h.offset).toEqual([10, 20, 30]);
    expect(h.isCompressed).toBe(false);
  });

  it('detects LAZ compression and masks the format bit', () => {
    const h = parseLasHeader(makeLas([{x: 0, y: 0, z: 0}], {compressed: true}));
    expect(h.isCompressed).toBe(true);
    expect(h.pointDataFormat).toBe(3);
  });

  it('rejects non-LAS buffers', () => {
    expect(() => parseLasHeader(new ArrayBuffer(300))).toThrow(/magic/);
  });
});

describe('parseLas', () => {
  it('reports the bbox minimum it took off as the origin', () => {
    const cloud = parseLas(
      makeLas(
        [
          {x: 500000, y: 4000000, z: 100},
          {x: 500010, y: 4000005, z: 102.5},
        ],
        {offset: [500000, 4000000, 100]}
      )
    );
    expect(cloud.origin).toEqual([500000, 4000000, 100]);
  });

  it('decodes positions re-centered on the bbox minimum', () => {
    const cloud = parseLas(
      makeLas(
        [
          {x: 500000, y: 4000000, z: 100},
          {x: 500010, y: 4000005, z: 102.5},
        ],
        // Real georeferenced files keep raw int32 values small via the offset.
        {offset: [500000, 4000000, 100]}
      )
    );
    expect(cloud.count).toBe(2);
    // Min corner (500000, 4000000, 100) maps to the origin.
    expect(cloud.positions[0]).toBeCloseTo(0, 3);
    expect(cloud.positions[1]).toBeCloseTo(0, 3);
    expect(cloud.positions[2]).toBeCloseTo(0, 3);
    expect(cloud.positions[3]).toBeCloseTo(10, 3);
    expect(cloud.positions[4]).toBeCloseTo(5, 3);
    expect(cloud.positions[5]).toBeCloseTo(2.5, 3);
  });

  it('extracts intensity, classification, and 8-bit-style RGB', () => {
    const cloud = parseLas(
      makeLas([
        {x: 0, y: 0, z: 0, intensity: 100, classification: 2, rgb: [255, 128, 0]},
        {x: 1, y: 1, z: 1, intensity: 50, classification: 6, rgb: [0, 255, 64]},
      ])
    );
    expect(Array.from(cloud.intensity!)).toEqual([100, 50]);
    expect(Array.from(cloud.classification!)).toEqual([2, 6]);
    expect(cloud.colors![0]).toBeCloseTo(1);
    expect(cloud.colors![1]).toBeCloseTo(128 / 255);
  });

  it('omits absent optional fields', () => {
    const cloud = parseLas(makeLas([{x: 0, y: 0, z: 0}]));
    expect(cloud.intensity).toBeNull();
    expect(cloud.classification).toBeNull();
  });

  it('refuses compressed buffers', () => {
    expect(() => parseLas(makeLas([{x: 0, y: 0, z: 0}], {compressed: true}))).toThrow(
      /laz-perf/
    );
  });
});
