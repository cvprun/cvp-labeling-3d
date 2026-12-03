import {describe, expect, it} from 'vitest';

import {
  parseAsciiPointCloud,
  parseNpyPointCloud,
  parsePointLabels,
  parseSylkPointCloud,
} from '@/lib/point-cloud-parse';

describe('parseAsciiPointCloud', () => {
  it('parses whitespace xyz lines', () => {
    const r = parseAsciiPointCloud('1 2 3\n4 5 6\n');
    expect(r.count).toBe(2);
    expect(Array.from(r.positions)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(r.colors).toBeNull();
  });

  it('parses csv with a header row and 0-255 colors', () => {
    const r = parseAsciiPointCloud('x,y,z,r,g,b\n0,0,0,255,0,0\n1,1,1,0,255,0\n');
    expect(r.count).toBe(2);
    expect(Array.from(r.positions)).toEqual([0, 0, 0, 1, 1, 1]);
    expect(r.colors).not.toBeNull();
    expect(Array.from(r.colors!)).toEqual([1, 0, 0, 0, 1, 0]);
  });

  it('reads column 4 as intensity when there is no RGB', () => {
    const r = parseAsciiPointCloud('# comment\n1 2 3 0.5\n4 5 6 0.25\n');
    expect(r.count).toBe(2);
    expect(r.colors).toBeNull();
    expect(r.intensity).not.toBeNull();
    expect(Array.from(r.intensity!)).toEqual([0.5, 0.25]);
  });

  it('reads column 7 as intensity after RGB', () => {
    const r = parseAsciiPointCloud('1 2 3 255 0 0 12\n4 5 6 0 255 0 34\n');
    expect(r.count).toBe(2);
    expect(r.colors).not.toBeNull();
    expect(Array.from(r.intensity!)).toEqual([12, 34]);
  });

  it('drops intensity when rows are inconsistent', () => {
    const r = parseAsciiPointCloud('1 2 3 0.5\n4 5 6\n');
    expect(r.count).toBe(2);
    expect(r.intensity).toBeNull();
  });

  it('throws on empty input', () => {
    expect(() => parseAsciiPointCloud('\n\n')).toThrow();
  });
});

describe('parseSylkPointCloud', () => {
  // A row where the first C record carries Y and later cells omit it,
  // exercising SYLK's "row persists from the previous record" rule.
  const HEADER = 'ID;PWXL;N;E\nB;Y3;X3';

  it('parses a SYLK grid with a header row', () => {
    const slk = [
      HEADER,
      'C;X1;Y1;K"x"',
      'C;X2;K"y"',
      'C;X3;K"z"',
      'C;X1;Y2;K1',
      'C;X2;K2',
      'C;X3;K3',
      'C;X1;Y3;K4',
      'C;X2;K5',
      'C;X3;K6',
      'E',
    ].join('\n');
    const r = parseSylkPointCloud(slk);
    expect(r.count).toBe(2);
    expect(Array.from(r.positions)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(r.colors).toBeNull();
  });

  it('parses xyz + 0-255 rgb columns and normalizes colors', () => {
    // One cell per C record, as real SYLK writers emit.
    const cell = (col: number, row: number | null, val: number): string =>
      row === null ? `C;X${col};K${val}` : `C;X${col};Y${row};K${val}`;
    const dataRow = (row: number, cols: number[]): string[] =>
      cols.map((v, i) => cell(i + 1, i === 0 ? row : null, v));
    const slk = [
      HEADER,
      ...dataRow(1, [0, 0, 0, 255, 0, 0]),
      ...dataRow(2, [1, 1, 1, 0, 255, 0]),
      'E',
    ].join('\n');
    const r = parseSylkPointCloud(slk);
    expect(r.count).toBe(2);
    expect(Array.from(r.positions)).toEqual([0, 0, 0, 1, 1, 1]);
    expect(Array.from(r.colors!)).toEqual([1, 0, 0, 0, 1, 0]);
  });

  it('throws when the grid has no numeric rows', () => {
    expect(() => parseSylkPointCloud('ID;PWXL;N;E\nC;X1;Y1;K"x"\nE')).toThrow();
  });

  it('reads F-record cursor positioning with a value-only C record', () => {
    // Real-writer style (e.g. EGW profile exports): an `F;Y;X` record moves
    // the cursor, then a bare `C;K<value>` writes the value there. CRLF too.
    const slk = [
      'ID;PWXL;N;F',
      '',
      'F;Y1;X1',
      'C;K25.428',
      'F;Y1;X2',
      'C;K125.220',
      'F;Y2;X1',
      'C;K25.400',
      'F;Y2;X2',
      'C;K125.222',
      'E',
    ].join('\r\n');
    const r = parseSylkPointCloud(slk);
    // Two columns → 2-D points placed on the z = 0 plane.
    expect(r.count).toBe(2);
    const p = Array.from(r.positions);
    [25.428, 125.22, 0, 25.4, 125.222, 0].forEach((v, i) =>
      expect(p[i]).toBeCloseTo(v, 3)
    );
  });
});

/** Build a minimal little-endian float32 .npy (version 1.0). */
function makeNpy(shape: [number, number], values: number[]): ArrayBuffer {
  const header = `{'descr': '<f4', 'fortran_order': False, 'shape': (${shape[0]}, ${shape[1]}), }`;
  const headerBytes = new TextEncoder().encode(header);
  const total = 10 + headerBytes.length + values.length * 4;
  const buf = new ArrayBuffer(total);
  const dv = new DataView(buf);
  const magic = [0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59];
  magic.forEach((b, i) => dv.setUint8(i, b));
  dv.setUint8(6, 1);
  dv.setUint8(7, 0);
  dv.setUint16(8, headerBytes.length, true);
  headerBytes.forEach((b, i) => dv.setUint8(10 + i, b));
  const dataStart = 10 + headerBytes.length;
  values.forEach((v, i) => dv.setFloat32(dataStart + i * 4, v, true));
  return buf;
}

describe('parseNpyPointCloud', () => {
  it('parses an (N, 3) coordinate array', () => {
    const r = parseNpyPointCloud(makeNpy([2, 3], [1, 2, 3, 4, 5, 6]));
    expect(r.count).toBe(2);
    expect(Array.from(r.positions)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(r.colors).toBeNull();
  });

  it('parses an (N, 4) coord+intensity array', () => {
    const r = parseNpyPointCloud(makeNpy([2, 4], [1, 2, 3, 7, 4, 5, 6, 9]));
    expect(r.count).toBe(2);
    expect(Array.from(r.positions)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(r.colors).toBeNull();
    expect(Array.from(r.intensity!)).toEqual([7, 9]);
  });

  it('parses an (N, 6) coord+color array and normalizes colors', () => {
    const r = parseNpyPointCloud(makeNpy([1, 6], [1, 2, 3, 255, 128, 0]));
    expect(r.count).toBe(1);
    expect(Array.from(r.positions)).toEqual([1, 2, 3]);
    expect(r.colors).not.toBeNull();
    expect(r.colors![0]).toBeCloseTo(1);
    expect(r.colors![1]).toBeCloseTo(128 / 255);
    expect(r.colors![2]).toBeCloseTo(0);
  });

  it('parses 1-D segment.npy as point labels', () => {
    const header = `{'descr': '<i4', 'fortran_order': False, 'shape': (3,), }`;
    const headerBytes = new TextEncoder().encode(header);
    const buf = new ArrayBuffer(10 + headerBytes.length + 12);
    const dv = new DataView(buf);
    [0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59].forEach((b, i) => dv.setUint8(i, b));
    dv.setUint8(6, 1);
    dv.setUint16(8, headerBytes.length, true);
    headerBytes.forEach((b, i) => dv.setUint8(10 + i, b));
    const dataStart = 10 + headerBytes.length;
    [2, 0, 5].forEach((v, i) => dv.setInt32(dataStart + i * 4, v, true));
    const labels = parsePointLabels(buf, 'segment.npy');
    expect(Array.from(labels)).toEqual([2, 0, 5]);
  });

  it('rejects a 1-D label array', () => {
    // shape (3,) — a label file, not geometry.
    const header = `{'descr': '<i4', 'fortran_order': False, 'shape': (3,), }`;
    const headerBytes = new TextEncoder().encode(header);
    const buf = new ArrayBuffer(10 + headerBytes.length + 12);
    const dv = new DataView(buf);
    [0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59].forEach((b, i) => dv.setUint8(i, b));
    dv.setUint8(6, 1);
    dv.setUint16(8, headerBytes.length, true);
    headerBytes.forEach((b, i) => dv.setUint8(10 + i, b));
    expect(() => parseNpyPointCloud(buf)).toThrow();
  });
});
