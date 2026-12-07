// Parsers for point-cloud geometry formats the Three.js loaders don't cover:
// ASCII clouds (.txt/.csv/.xyz), SYLK spreadsheets (.slk) and single NumPy
// arrays (.npy). Each returns a flat, render-ready representation (positions +
// optional per-point colors) so the caller can build a BufferGeometry without
// depending on THREE here.

/**
 * 라벨 후보 필드가 어느 축인지. `semantic` = 값 하나가 클래스 하나,
 * `instance` = 값 하나가 객체 하나, `index` = 라벨이 아닌 색인(스캔 출처·병합
 * 순서). `docs/plans/point-cloud-upload-format-roadmap.md` D6.
 */
export type PointLabelFieldKind = 'semantic' | 'instance' | 'index';

/** 파일이 실어 온 per-point 정수 필드 하나 (라벨 후보). */
export interface PointLabelField {
  /** 파일의 원래 속성 이름 (예: 'scalar_instance_label', 'label'). */
  name: string;
  /** 길이 = count. 비유한 값은 -1. */
  values: Int32Array;
  /** 고유값 개수. */
  distinct: number;
  /** 추정 축. 사용자가 덮어쓸 수 있다. */
  kind: PointLabelFieldKind;
}

/** 후보가 되지 못한 속성과 그 이유 (조용히 버리지 않는다). */
export interface PointLabelFieldRejection {
  name: string;
  reason:
    | 'fractional'
    | 'outOfRange'
    | 'tooManyDistinct'
    | 'countMismatch'
    | 'listProperty'
    | 'allZero';
  /** 사용자에게 보여 줄 수치 (예: '고유값 > 256'). */
  detail?: string;
}

export interface ParsedPointCloud {
  /** Flat XYZ coordinates, length = count * 3. */
  positions: Float32Array;
  /** Flat RGB colors in 0..1, length = count * 3, or null when absent. */
  colors: Float32Array | null;
  /** Per-point scalar intensity (raw units, length = count) when present. */
  intensity?: Float32Array | null;
  /** Per-point classification codes (LAS / Pointcept segment), importable as labels. */
  classification?: Int32Array | null;
  /** Every per-point integer field the file carried, in file order. */
  labelFields?: PointLabelField[];
  /** Properties that could not be label candidates, with the reason. */
  labelFieldRejections?: PointLabelFieldRejection[];
  /** Per-point instance ids (Pointcept instance.npy), importable with labels. */
  instanceIds?: Int32Array | null;
  /** Flat texture coordinates (PLY s/t or u/v), length = count * 2. */
  uv?: Float32Array | null;
  /** Number of points. */
  count: number;
  /**
   * 읽으며 파일 좌표에서 뺀 이동량(LAS · LAZ 는 머리의 경계 최솟값). 없으면 파일 좌표 그대로다. 시퀀스는 모든 프레임을
   * 첫 프레임의 이동량에 맞춘다(`sequence-origin.ts`).
   */
  origin?: [number, number, number];
}

/** Scale a raw color channel set to 0..1 if it looks like 0..255 data. */
function normalizeColors(colors: Float32Array): Float32Array {
  let max = 0;
  for (let i = 0; i < colors.length; i++) {
    if (colors[i] > max) max = colors[i];
  }
  if (max > 1.0001) {
    for (let i = 0; i < colors.length; i++) colors[i] /= 255;
  }
  return colors;
}

/**
 * Map tabular rows (each a list of string tokens) to a point cloud. Column
 * layouts:
 * - `x y` — 2-D points (a profile/cross-section); z defaults to 0
 * - `x y z` — geometry only
 * - `x y z i` (4-5 cols) — column 4 is scalar intensity (LiDAR convention)
 * - `x y z r g b` — RGB in columns 4-6
 * - `x y z r g b i` (7+ cols) — RGB plus intensity in column 7
 * Rows whose leading coordinate tokens are not finite numbers (e.g. a header
 * row like "x,y,z,r,g,b") are skipped. Shared by the ASCII and SYLK parsers.
 */
function parsePointCloudRows(rows: string[][]): ParsedPointCloud {
  const xs: number[] = [];
  const cs: number[] = [];
  const is: number[] = [];
  let hasColor = true;
  let hasIntensity = true;
  for (const parts of rows) {
    if (parts.length < 2) continue;
    const x = Number(parts[0]);
    const y = Number(parts[1]);
    // A 2-column row is a 2-D point; place it on the z = 0 plane.
    const z = parts.length >= 3 ? Number(parts[2]) : 0;
    // Skip header rows (e.g. "x,y,z,r,g,b") whose leading tokens aren't numeric.
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    xs.push(x, y, z);
    if (hasColor && parts.length >= 6) {
      const r = Number(parts[3]);
      const g = Number(parts[4]);
      const b = Number(parts[5]);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        cs.push(r, g, b);
      } else {
        hasColor = false;
      }
    } else {
      hasColor = false;
    }
    // Intensity: column 4 when there is no RGB, column 7 after RGB.
    if (hasIntensity) {
      const iTok =
        parts.length >= 7
          ? parts[6]
          : parts.length < 6 && parts.length >= 4
            ? parts[3]
            : undefined;
      const iVal = iTok === undefined ? NaN : Number(iTok);
      if (Number.isFinite(iVal)) {
        is.push(iVal);
      } else {
        hasIntensity = false;
      }
    }
  }
  const count = xs.length / 3;
  if (count === 0) throw new Error('No points found in point cloud');
  const colors =
    hasColor && cs.length === xs.length ? normalizeColors(Float32Array.from(cs)) : null;
  const intensity = hasIntensity && is.length === count ? Float32Array.from(is) : null;
  return {positions: Float32Array.from(xs), colors, intensity, count};
}

/**
 * Parse an ASCII point cloud. Each non-empty, non-comment line is one point
 * with whitespace- or comma-separated numbers. See `parsePointCloudRows` for
 * the column layouts; a leading header line (non-numeric first token) is
 * skipped.
 */
export function parseAsciiPointCloud(text: string): ParsedPointCloud {
  const rows: string[][] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    rows.push(line.split(/[\s,]+/));
  }
  return parsePointCloudRows(rows);
}

/**
 * Split one SYLK record line into `;`-separated fields, treating a doubled
 * `;;` as an escaped literal semicolon (the SYLK escape convention).
 */
function splitSylkFields(line: string): string[] {
  const fields: string[] = [];
  let cur = '';
  for (let i = 0; i < line.length; i++) {
    if (line[i] === ';') {
      if (line[i + 1] === ';') {
        cur += ';';
        i++;
      } else {
        fields.push(cur);
        cur = '';
      }
    } else {
      cur += line[i];
    }
  }
  fields.push(cur);
  return fields;
}

/**
 * Parse a SYLK (SYmbolic LinK, .slk) spreadsheet into a dense, row-major grid
 * of cell strings. The active cell position (column `X`, row `Y`) is tracked
 * across records: it may be set by a `C` (cell) record itself or by a
 * preceding `F` (format) record — a common writer style is `F;Y1;X1` to move
 * the cursor followed by `C;K25.4` to write the value there. `C` records carry
 * the value (`K`); either coordinate persists when omitted. String constants
 * are unquoted; missing cells become ''.
 */
function parseSylkGrid(text: string): string[][] {
  const cells = new Map<number, Map<number, string>>();
  let maxCol = 0;
  let curRow = 1;
  let curCol = 1;
  // Split on any line ending (\r\n, \n, or a lone \r for classic exports).
  for (const line of text.split(/\r\n|\r|\n/)) {
    const type = line[0];
    // F positions the cursor; C positions and/or writes a value. Ignore the
    // rest (ID, B, P, E, …).
    if (type !== 'C' && type !== 'F') continue;
    const fields = splitSylkFields(line);
    let value: string | undefined;
    for (let i = 1; i < fields.length; i++) {
      const code = fields[i][0];
      const rest = fields[i].slice(1);
      if (code === 'X') {
        const n = parseInt(rest, 10);
        if (Number.isFinite(n)) curCol = n;
      } else if (code === 'Y') {
        const n = parseInt(rest, 10);
        if (Number.isFinite(n)) curRow = n;
      } else if (code === 'K' && type === 'C') {
        value = rest;
      }
    }
    if (value === undefined) continue;
    if (value.length >= 2 && value[0] === '"' && value[value.length - 1] === '"') {
      value = value.slice(1, -1);
    }
    let row = cells.get(curRow);
    if (!row) {
      row = new Map();
      cells.set(curRow, row);
    }
    row.set(curCol, value);
    if (curCol > maxCol) maxCol = curCol;
  }
  return [...cells.keys()]
    .sort((a, b) => a - b)
    .map(r => {
      const row = cells.get(r)!;
      const arr: string[] = [];
      for (let c = 1; c <= maxCol; c++) arr.push(row.get(c) ?? '');
      return arr;
    });
}

/**
 * Parse a SYLK point cloud. The spreadsheet grid is read as tabular point rows
 * (x y z [rgb] [intensity]); see `parsePointCloudRows` for the column layouts.
 * A leading header row (non-numeric first cell) is skipped.
 */
export function parseSylkPointCloud(text: string): ParsedPointCloud {
  return parsePointCloudRows(parseSylkGrid(text));
}

interface NpyHeader {
  dtype: string;
  fortranOrder: boolean;
  shape: number[];
  dataOffset: number;
}

const NPY_MAGIC = [0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59]; // \x93NUMPY

function parseNpyHeader(view: DataView): NpyHeader {
  for (let i = 0; i < NPY_MAGIC.length; i++) {
    if (view.getUint8(i) !== NPY_MAGIC[i]) {
      throw new Error('Not a .npy file (bad magic)');
    }
  }
  const major = view.getUint8(6);
  let headerLen: number;
  let headerStart: number;
  if (major >= 2) {
    headerLen = view.getUint32(8, true);
    headerStart = 12;
  } else {
    headerLen = view.getUint16(8, true);
    headerStart = 10;
  }
  let header = '';
  for (let i = 0; i < headerLen; i++) {
    header += String.fromCharCode(view.getUint8(headerStart + i));
  }
  const descrMatch = header.match(/'descr'\s*:\s*'([^']+)'/);
  const fortranMatch = header.match(/'fortran_order'\s*:\s*(True|False)/);
  const shapeMatch = header.match(/'shape'\s*:\s*\(([^)]*)\)/);
  if (!descrMatch || !shapeMatch) throw new Error('Malformed .npy header');
  const shape = shapeMatch[1]
    .split(',')
    .map(s => s.trim())
    .filter(s => s.length > 0)
    .map(s => parseInt(s, 10));
  return {
    dtype: descrMatch[1],
    fortranOrder: fortranMatch ? fortranMatch[1] === 'True' : false,
    shape,
    dataOffset: headerStart + headerLen,
  };
}

/** Build a (value, byteSize) reader for the supported NumPy dtypes. */
function npyReader(
  view: DataView,
  dtype: string
): {size: number; read: (offset: number) => number} {
  const little = dtype[0] !== '>';
  const kind = dtype.replace(/^[<>|=]/, '');
  switch (kind) {
    case 'f4':
      return {size: 4, read: o => view.getFloat32(o, little)};
    case 'f8':
      return {size: 8, read: o => view.getFloat64(o, little)};
    case 'i1':
      return {size: 1, read: o => view.getInt8(o)};
    case 'u1':
      return {size: 1, read: o => view.getUint8(o)};
    case 'i2':
      return {size: 2, read: o => view.getInt16(o, little)};
    case 'u2':
      return {size: 2, read: o => view.getUint16(o, little)};
    case 'i4':
      return {size: 4, read: o => view.getInt32(o, little)};
    case 'u4':
      return {size: 4, read: o => view.getUint32(o, little)};
    case 'f2': {
      // float16 → float32
      return {
        size: 2,
        read: o => halfToFloat(view.getUint16(o, little)),
      };
    }
    default:
      throw new Error(`Unsupported .npy dtype: ${dtype}`);
  }
}

function halfToFloat(h: number): number {
  const sign = (h & 0x8000) >> 15;
  const exp = (h & 0x7c00) >> 10;
  const frac = h & 0x03ff;
  if (exp === 0) return (sign ? -1 : 1) * Math.pow(2, -14) * (frac / 1024);
  if (exp === 0x1f) return frac ? NaN : (sign ? -1 : 1) * Infinity;
  return (sign ? -1 : 1) * Math.pow(2, exp - 15) * (1 + frac / 1024);
}

/**
 * Parse a per-point label file into one integer per point. Supports:
 * `.npy` (1-D or (N,1) int array), `.label` (SemanticKITTI: uint32 per point,
 * low 16 bits = semantic class), and `.labels`/`.txt`/`.csv` (ASCII integers,
 * one per whitespace/comma-separated token). These are imported as annotations,
 * not samples.
 */
export function parsePointLabels(buffer: ArrayBuffer, fileName: string): Int32Array {
  const dot = fileName.lastIndexOf('.');
  const ext = dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : '';
  if (ext === 'npy') {
    const {data} = parseNpyArray(buffer);
    return Int32Array.from(data, v => Math.round(v));
  }
  if (ext === 'label') {
    const view = new DataView(buffer);
    const n = Math.floor(buffer.byteLength / 4);
    const out = new Int32Array(n);
    for (let i = 0; i < n; i++) out[i] = view.getUint32(i * 4, true) & 0xffff;
    return out;
  }
  const text = new TextDecoder().decode(buffer);
  const tokens = text.split(/[\s,]+/).filter(t => t.length > 0);
  const out = new Int32Array(tokens.length);
  for (let i = 0; i < tokens.length; i++) {
    const v = parseInt(tokens[i], 10);
    out[i] = Number.isFinite(v) ? v : -1;
  }
  return out;
}

export interface NpyArray {
  /** Values flattened in C (row-major) order. */
  data: Float32Array;
  /** Array dimensions, e.g. [N], [N, 3] or [N, 6]. */
  shape: number[];
}

/**
 * Parse any NumPy `.npy` array into a flat, C-ordered Float32Array plus its
 * shape. Used for Pointcept bundles (coord/color/segment .npy). Both C- and
 * Fortran-ordered 1-D/2-D arrays are handled; values are coerced to float.
 */
export function parseNpyArray(buffer: ArrayBuffer): NpyArray {
  const view = new DataView(buffer);
  const {dtype, fortranOrder, shape, dataOffset} = parseNpyHeader(view);
  const {size, read} = npyReader(view, dtype);
  const total = shape.reduce((a, b) => a * b, 1);
  const data = new Float32Array(total);
  if (fortranOrder && shape.length === 2) {
    // Column-major storage → row-major output: (i, c) stored at c*rows + i.
    const rows = shape[0];
    const cols = shape[1];
    for (let i = 0; i < rows; i++) {
      for (let c = 0; c < cols; c++) {
        data[i * cols + c] = read(dataOffset + (c * rows + i) * size);
      }
    }
  } else {
    // C order (or 1-D, where order is irrelevant): sequential read.
    for (let i = 0; i < total; i++) data[i] = read(dataOffset + i * size);
  }
  return {data, shape};
}

/**
 * Parse a single NumPy `.npy` array as a point cloud. Accepts `(N, 3)` (XYZ),
 * `(N, 4)` (XYZ + intensity, the LiDAR convention), or `(N, 6)` (XYZ + RGB).
 * A 1-D array is rejected here — it is a per-point label file, not geometry
 * (those go through the annotation import path).
 */
export function parseNpyPointCloud(buffer: ArrayBuffer): ParsedPointCloud {
  const {data, shape} = parseNpyArray(buffer);
  if (shape.length !== 2 || (shape[1] !== 3 && shape[1] !== 4 && shape[1] !== 6)) {
    throw new Error(
      `Unsupported .npy shape [${shape.join(', ')}]; expected (N, 3), (N, 4) or (N, 6)`
    );
  }
  const rows = shape[0];
  const cols = shape[1];
  const positions = new Float32Array(rows * 3);
  let colors: Float32Array | null = cols === 6 ? new Float32Array(rows * 3) : null;
  const intensity: Float32Array | null = cols === 4 ? new Float32Array(rows) : null;
  for (let i = 0; i < rows; i++) {
    positions[i * 3] = data[i * cols];
    positions[i * 3 + 1] = data[i * cols + 1];
    positions[i * 3 + 2] = data[i * cols + 2];
    if (colors) {
      colors[i * 3] = data[i * cols + 3];
      colors[i * 3 + 1] = data[i * cols + 4];
      colors[i * 3 + 2] = data[i * cols + 5];
    }
    if (intensity) {
      intensity[i] = data[i * cols + 3];
    }
  }
  if (colors) colors = normalizeColors(colors);
  return {positions, colors, intensity, count: rows};
}

/**
 * Build a render-ready cloud from a Pointcept-style set of `.npy` arrays:
 * `coord` `(N, 3)` is required; `color` `(N, 3)` and a 1-D per-point scalar
 * (`strength`/`intensity`) are optional.
 */
export function pointCloudFromNpyArrays(
  coordBuffer: ArrayBuffer,
  colorBuffer?: ArrayBuffer | null,
  intensityBuffer?: ArrayBuffer | null
): ParsedPointCloud {
  const coord = parseNpyArray(coordBuffer);
  if (coord.shape.length !== 2 || coord.shape[1] !== 3) {
    throw new Error(`coord.npy must be (N, 3); got [${coord.shape.join(', ')}]`);
  }
  const count = coord.shape[0];
  let colors: Float32Array | null = null;
  if (colorBuffer) {
    const color = parseNpyArray(colorBuffer);
    if (color.shape.length === 2 && color.shape[1] === 3 && color.shape[0] === count) {
      colors = normalizeColors(Float32Array.from(color.data));
    }
  }
  let intensity: Float32Array | null = null;
  if (intensityBuffer) {
    const arr = parseNpyArray(intensityBuffer);
    const flatCount = arr.shape.reduce((a, b) => a * b, 1);
    if (flatCount === count) {
      intensity = arr.data;
    }
  }
  return {positions: coord.data, colors, intensity, count};
}
