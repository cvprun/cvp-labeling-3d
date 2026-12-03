/**
 * PLY 헤더 스캔과 per-point 정수 컬럼 하나만 읽는 얇은 리더.
 *
 * 라벨 후보를 찾으려면 파일이 실어 온 속성 **이름을 미리** 알아야 한다(three 의
 * `PLYLoader` 는 `setCustomPropertyNameMapping` 에 적은 이름만 어트리뷰트로
 * 만들어 준다). 그 이름은 헤더에만 있으므로 헤더를 먼저 읽고, 값이 필요할 때는
 * 좌표·색 버퍼를 만들지 않고 stride 오프셋만 훑는다 —
 * `docs/plans/point-cloud-upload-format-roadmap.md` §4.3 (D13).
 */

/** PLY 스칼라 타입(별칭 포함)의 표준 이름. */
export type PlyScalarType =
  'char' | 'uchar' | 'short' | 'ushort' | 'int' | 'uint' | 'float' | 'double';

export type PlyPropertyType = PlyScalarType | 'list';

export interface PlyProperty {
  name: string;
  type: PlyPropertyType;
}

export interface PlyElement {
  name: string;
  count: number;
  properties: PlyProperty[];
}

export type PlyFormat = 'ascii' | 'binary_little_endian' | 'binary_big_endian';

export interface PlyHeader {
  format: PlyFormat;
  /** 헤더 다음 바이트(본문 시작) 오프셋. */
  headerLength: number;
  elements: PlyElement[];
}

/** 읽어 온 정수 컬럼 하나와, 라벨 후보 판정에 필요한 집계. */
export interface PlyIntColumn {
  /** 길이 = 요소 개수. 비유한 값은 -1. */
  values: Int32Array;
  /** 소수부가 있던 값의 개수(0 이면 순수 정수 필드). */
  fractional: number;
  /** Int32 범위를 벗어난 값의 개수. */
  outOfRange: number;
}

/** 헤더는 이 길이 안에 `end_header` 가 나와야 한다. */
export const PLY_HEADER_MAX_BYTES = 64 * 1024;

/** 한 번에 읽는 본문 바이트(레코드 경계에 맞춰 잘라 쓴다). */
const READ_CHUNK_BYTES = 4 * 1024 * 1024;

const SCALAR_BYTES: Record<PlyScalarType, number> = {
  char: 1,
  uchar: 1,
  short: 2,
  ushort: 2,
  int: 4,
  uint: 4,
  float: 4,
  double: 8,
};

/** PLY 가 허용하는 타입 별칭(`int32`, `float64`, `uint8` …)을 표준 이름으로. */
const TYPE_ALIASES: Record<string, PlyScalarType> = {
  int8: 'char',
  uint8: 'uchar',
  int16: 'short',
  uint16: 'ushort',
  int32: 'int',
  uint32: 'uint',
  float32: 'float',
  float64: 'double',
};

function scalarType(token: string): PlyScalarType | null {
  const lower = token.toLowerCase();
  if (lower in SCALAR_BYTES) {
    return lower as PlyScalarType;
  }
  return TYPE_ALIASES[lower] ?? null;
}

/**
 * 헤더만 ASCII 로 읽는다. 바이너리 본문이 섞여 있어도 `end_header` 앞은 ASCII 라
 * latin1 로 디코드해도 안전하다.
 */
export function scanPlyHeader(bytes: Uint8Array): PlyHeader {
  const head = bytes.subarray(0, Math.min(bytes.length, PLY_HEADER_MAX_BYTES));
  const text = new TextDecoder('latin1').decode(head);
  const marker = text.indexOf('end_header');
  if (marker < 0) {
    throw new Error('PLY: end_header not found in the first 64 KiB');
  }
  const newline = text.indexOf('\n', marker);
  if (newline < 0) {
    throw new Error('PLY: end_header is not terminated');
  }
  // 오프셋은 바이트 단위다. 헤더는 ASCII 라 문자 수 = 바이트 수.
  const headerLength = newline + 1;

  const lines = text.slice(0, marker).split('\n');
  if ((lines[0] ?? '').trim().toLowerCase() !== 'ply') {
    throw new Error('PLY: missing the ply magic line');
  }

  let format: PlyFormat | null = null;
  const elements: PlyElement[] = [];
  for (const raw of lines.slice(1)) {
    const parts = raw.trim().split(/\s+/);
    const keyword = (parts[0] ?? '').toLowerCase();
    if (keyword === 'format') {
      const name = (parts[1] ?? '').toLowerCase();
      if (
        name !== 'ascii' &&
        name !== 'binary_little_endian' &&
        name !== 'binary_big_endian'
      ) {
        throw new Error(`PLY: unknown format ${parts[1] ?? ''}`);
      }
      format = name;
    } else if (keyword === 'element') {
      const count = Number(parts[2]);
      if (!parts[1] || !Number.isInteger(count) || count < 0) {
        throw new Error(`PLY: bad element line "${raw.trim()}"`);
      }
      elements.push({name: parts[1], count, properties: []});
    } else if (keyword === 'property') {
      const element = elements[elements.length - 1];
      if (!element) {
        throw new Error('PLY: property before any element');
      }
      if ((parts[1] ?? '').toLowerCase() === 'list') {
        // `property list <countType> <valueType> <name>` — 가변 길이라 stride 가 없다.
        element.properties.push({name: parts[4] ?? '', type: 'list'});
      } else {
        const type = scalarType(parts[1] ?? '');
        if (!type || !parts[2]) {
          throw new Error(`PLY: bad property line "${raw.trim()}"`);
        }
        element.properties.push({name: parts[2], type});
      }
    }
  }

  if (!format) {
    throw new Error('PLY: missing format line');
  }
  if (!elements.some(element => element.name === 'vertex')) {
    throw new Error('PLY: no vertex element');
  }
  return {format, headerLength, elements};
}

/** 요소 하나의 고정 레코드 크기(바이트). list 속성이 있으면 null. */
export function plyElementStride(element: PlyElement): number | null {
  let stride = 0;
  for (const property of element.properties) {
    if (property.type === 'list') {
      return null;
    }
    stride += SCALAR_BYTES[property.type];
  }
  return stride;
}

/** vertex 요소의 고정 레코드 크기(바이트). list 속성이 섞이면 null. */
export function plyVertexStride(header: PlyHeader): number | null {
  const vertex = header.elements.find(element => element.name === 'vertex');
  return vertex ? plyElementStride(vertex) : null;
}

function readScalar(
  view: DataView,
  offset: number,
  type: PlyScalarType,
  littleEndian: boolean
): number {
  switch (type) {
    case 'char':
      return view.getInt8(offset);
    case 'uchar':
      return view.getUint8(offset);
    case 'short':
      return view.getInt16(offset, littleEndian);
    case 'ushort':
      return view.getUint16(offset, littleEndian);
    case 'int':
      return view.getInt32(offset, littleEndian);
    case 'uint':
      return view.getUint32(offset, littleEndian);
    case 'float':
      return view.getFloat32(offset, littleEndian);
    case 'double':
      return view.getFloat64(offset, littleEndian);
  }
}

/** 값 하나를 Int32 칸에 넣고, 넣으면서 잃은 것을 센다. */
function putInt(column: PlyIntColumn, index: number, value: number): void {
  if (!Number.isFinite(value)) {
    column.values[index] = -1;
    return;
  }
  const truncated = Math.trunc(value);
  if (truncated !== value) {
    column.fractional += 1;
  }
  if (truncated < -2147483648 || truncated > 2147483647) {
    column.outOfRange += 1;
    column.values[index] = -1;
    return;
  }
  column.values[index] = truncated;
}

interface VertexLayout {
  vertex: PlyElement;
  stride: number;
  /** 본문 시작부터 vertex 블록 첫 바이트까지. */
  blockOffset: number;
  /** 레코드 안에서 속성이 시작하는 바이트. */
  propertyOffset: number;
  type: PlyScalarType;
}

function binaryLayout(header: PlyHeader, property: string): VertexLayout {
  let blockOffset = header.headerLength;
  for (const element of header.elements) {
    if (element.name === 'vertex') {
      const stride = plyElementStride(element);
      if (stride === null) {
        throw new Error('PLY: vertex has a list property, so it has no stride');
      }
      let propertyOffset = 0;
      for (const candidate of element.properties) {
        if (candidate.type === 'list') {
          throw new Error('PLY: vertex has a list property, so it has no stride');
        }
        if (candidate.name === property) {
          return {
            vertex: element,
            stride,
            blockOffset,
            propertyOffset,
            type: candidate.type,
          };
        }
        propertyOffset += SCALAR_BYTES[candidate.type];
      }
      throw new Error(`PLY: vertex has no property "${property}"`);
    }
    // vertex 앞의 요소는 건너뛴다. 그러려면 그 요소도 고정 크기여야 한다.
    const stride = plyElementStride(element);
    if (stride === null) {
      throw new Error(
        `PLY: element "${element.name}" before vertex has a list property`
      );
    }
    blockOffset += stride * element.count;
  }
  throw new Error('PLY: no vertex element');
}

async function readBinaryColumn(
  blob: Blob,
  header: PlyHeader,
  property: string
): Promise<PlyIntColumn> {
  const layout = binaryLayout(header, property);
  const littleEndian = header.format === 'binary_little_endian';
  const count = layout.vertex.count;
  const column: PlyIntColumn = {
    values: new Int32Array(count),
    fractional: 0,
    outOfRange: 0,
  };
  // 한 청크에 레코드가 몇 개 들어가는지로 잘라 읽는다 — 레코드가 청크 경계에
  // 걸치면 값이 어긋난다.
  const perChunk = Math.max(1, Math.floor(READ_CHUNK_BYTES / layout.stride));
  for (let first = 0; first < count; first += perChunk) {
    const records = Math.min(perChunk, count - first);
    const start = layout.blockOffset + first * layout.stride;
    const slice = await blob
      .slice(start, start + records * layout.stride)
      .arrayBuffer();
    if (slice.byteLength < records * layout.stride) {
      throw new Error('PLY: body is shorter than the header promises');
    }
    const view = new DataView(slice);
    for (let i = 0; i < records; i += 1) {
      putInt(
        column,
        first + i,
        readScalar(
          view,
          i * layout.stride + layout.propertyOffset,
          layout.type,
          littleEndian
        )
      );
    }
  }
  return column;
}

async function readAsciiColumn(
  blob: Blob,
  header: PlyHeader,
  property: string
): Promise<PlyIntColumn> {
  const vertexIndex = header.elements.findIndex(element => element.name === 'vertex');
  const vertex = header.elements[vertexIndex];
  const tokenIndex = vertex.properties.findIndex(
    candidate => candidate.name === property
  );
  if (tokenIndex < 0) {
    throw new Error(`PLY: vertex has no property "${property}"`);
  }
  if (vertex.properties.some(candidate => candidate.type === 'list')) {
    throw new Error('PLY: vertex has a list property, so tokens are not fixed');
  }
  // ascii 본문은 줄 단위다. vertex 앞 요소의 줄 수만큼 건너뛴다(그 요소에 list
  // 속성이 있어도 줄 수는 요소 개수와 같다).
  const skipLines = header.elements
    .slice(0, vertexIndex)
    .reduce((sum, element) => sum + element.count, 0);

  const text = await blob.slice(header.headerLength).text();
  const column: PlyIntColumn = {
    values: new Int32Array(vertex.count),
    fractional: 0,
    outOfRange: 0,
  };
  let line = 0;
  let filled = 0;
  for (const raw of text.split('\n')) {
    const trimmed = raw.trim();
    if (!trimmed) {
      continue;
    }
    if (line < skipLines) {
      line += 1;
      continue;
    }
    if (filled >= vertex.count) {
      break;
    }
    const tokens = trimmed.split(/\s+/);
    putInt(column, filled, Number(tokens[tokenIndex] ?? Number.NaN));
    filled += 1;
    line += 1;
  }
  if (filled < vertex.count) {
    throw new Error('PLY: body is shorter than the header promises');
  }
  return column;
}

/**
 * vertex 요소의 속성 하나만 정수 컬럼으로 읽는다. 좌표·색 버퍼는 만들지 않으므로
 * 메모리는 `Int32Array(vertexCount)` 하나뿐이다.
 */
export function readPlyIntProperty(
  blob: Blob,
  header: PlyHeader,
  property: string
): Promise<PlyIntColumn> {
  return header.format === 'ascii'
    ? readAsciiColumn(blob, header, property)
    : readBinaryColumn(blob, header, property);
}

/** 앞부분만 읽어 헤더를 스캔한다. */
export async function scanPlyHeaderFromBlob(blob: Blob): Promise<PlyHeader> {
  const head = await blob.slice(0, PLY_HEADER_MAX_BYTES).arrayBuffer();
  return scanPlyHeader(new Uint8Array(head));
}
