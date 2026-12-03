import {describe, expect, it} from 'vitest';

import {
  plyElementStride,
  plyVertexStride,
  readPlyIntProperty,
  scanPlyHeader,
  scanPlyHeaderFromBlob,
  type PlyScalarType,
} from '@/lib/point-cloud-ply-header';

interface Prop {
  name: string;
  type: PlyScalarType;
}

const SIZES: Record<PlyScalarType, number> = {
  char: 1,
  uchar: 1,
  short: 2,
  ushort: 2,
  int: 4,
  uint: 4,
  float: 4,
  double: 8,
};

function writeScalar(
  view: DataView,
  offset: number,
  type: PlyScalarType,
  value: number,
  littleEndian: boolean
): void {
  switch (type) {
    case 'char':
      view.setInt8(offset, value);
      break;
    case 'uchar':
      view.setUint8(offset, value);
      break;
    case 'short':
      view.setInt16(offset, value, littleEndian);
      break;
    case 'ushort':
      view.setUint16(offset, value, littleEndian);
      break;
    case 'int':
      view.setInt32(offset, value, littleEndian);
      break;
    case 'uint':
      view.setUint32(offset, value, littleEndian);
      break;
    case 'float':
      view.setFloat32(offset, value, littleEndian);
      break;
    case 'double':
      view.setFloat64(offset, value, littleEndian);
      break;
  }
}

function header(props: readonly Prop[], count: number, format: string): string {
  const lines = ['ply', `format ${format} 1.0`, `element vertex ${count}`];
  for (const prop of props) {
    lines.push(`property ${prop.type} ${prop.name}`);
  }
  lines.push('end_header', '');
  return lines.join('\n');
}

/** 테스트용 바이너리 PLY 한 개. `rows[i][j]` = i 번째 점의 j 번째 속성. */
function binaryPly(
  props: readonly Prop[],
  rows: readonly number[][],
  littleEndian = true
): Blob {
  const stride = props.reduce((sum, prop) => sum + SIZES[prop.type], 0);
  const body = new ArrayBuffer(stride * rows.length);
  const view = new DataView(body);
  rows.forEach((row, index) => {
    let offset = index * stride;
    props.forEach((prop, column) => {
      writeScalar(view, offset, prop.type, row[column], littleEndian);
      offset += SIZES[prop.type];
    });
  });
  const format = littleEndian ? 'binary_little_endian' : 'binary_big_endian';
  return new Blob([header(props, rows.length, format), body]);
}

function asciiPly(props: readonly Prop[], rows: readonly number[][]): Blob {
  const body = rows.map(row => row.join(' ')).join('\n') + '\n';
  return new Blob([header(props, rows.length, 'ascii'), body]);
}

/** 실측 파일(`60_final.ply`)과 같은 속성 구성. */
const CLOUD_COMPARE_PROPS: Prop[] = [
  {name: 'x', type: 'float'},
  {name: 'y', type: 'float'},
  {name: 'z', type: 'float'},
  {name: 'red', type: 'uchar'},
  {name: 'green', type: 'uchar'},
  {name: 'blue', type: 'uchar'},
  {name: 'nx', type: 'float'},
  {name: 'ny', type: 'float'},
  {name: 'nz', type: 'float'},
  {name: 'scalar_instance_label', type: 'float'},
  {name: 'scalar_Original_cloud_index', type: 'float'},
];

function cloudCompareRows(labels: readonly number[]): number[][] {
  return labels.map((label, index) => [
    index,
    index + 0.5,
    index - 0.5,
    10,
    20,
    30,
    0,
    0,
    1,
    label,
    Math.max(0, label),
  ]);
}

describe('scanPlyHeader', () => {
  it('reads the format, the vertex element and every scalar property', () => {
    const bytes = new TextEncoder().encode(
      header(CLOUD_COMPARE_PROPS, 3, 'binary_little_endian')
    );
    const parsed = scanPlyHeader(bytes);
    expect(parsed.format).toBe('binary_little_endian');
    expect(parsed.elements).toHaveLength(1);
    expect(parsed.elements[0]).toMatchObject({name: 'vertex', count: 3});
    expect(parsed.elements[0].properties.map(p => p.name)).toEqual(
      CLOUD_COMPARE_PROPS.map(p => p.name)
    );
    // 실측 stride: 3*4 + 3*1 + 3*4 + 4 + 4 = 35 바이트.
    expect(plyVertexStride(parsed)).toBe(35);
    expect(parsed.headerLength).toBe(bytes.length);
  });

  it('normalizes type aliases and keeps comments out of the way', () => {
    const text = [
      'ply',
      'format ascii 1.0',
      'comment made by a tool',
      'obj_info whatever',
      'element vertex 2',
      'property float32 x',
      'property int32 label',
      'end_header',
      '',
    ].join('\n');
    const parsed = scanPlyHeader(new TextEncoder().encode(text));
    expect(parsed.elements[0].properties).toEqual([
      {name: 'x', type: 'float'},
      {name: 'label', type: 'int'},
    ]);
    expect(plyVertexStride(parsed)).toBe(8);
  });

  it('finds the vertex element when it is not the first one', () => {
    const text = [
      'ply',
      'format binary_little_endian 1.0',
      'element camera 1',
      'property float view_px',
      'element vertex 2',
      'property float x',
      'property uchar label',
      'end_header',
      '',
    ].join('\n');
    const parsed = scanPlyHeader(new TextEncoder().encode(text));
    expect(parsed.elements.map(e => e.name)).toEqual(['camera', 'vertex']);
    expect(plyVertexStride(parsed)).toBe(5);
    expect(plyElementStride(parsed.elements[0])).toBe(4);
  });

  it('reports a list property instead of guessing a stride', () => {
    const text = [
      'ply',
      'format ascii 1.0',
      'element vertex 1',
      'property float x',
      'property list uchar int vertex_indices',
      'end_header',
      '',
    ].join('\n');
    const parsed = scanPlyHeader(new TextEncoder().encode(text));
    expect(parsed.elements[0].properties[1]).toEqual({
      name: 'vertex_indices',
      type: 'list',
    });
    expect(plyVertexStride(parsed)).toBeNull();
  });

  it('throws when the header is missing, unterminated or has no vertex', () => {
    expect(() =>
      scanPlyHeader(new TextEncoder().encode('ply\nformat ascii 1.0\n'))
    ).toThrow(/end_header/);
    expect(() =>
      scanPlyHeader(new TextEncoder().encode('ply\nformat ascii 1.0\nend_header'))
    ).toThrow(/terminated/);
    expect(() =>
      scanPlyHeader(
        new TextEncoder().encode('ply\nformat ascii 1.0\nelement face 1\nend_header\n')
      )
    ).toThrow(/vertex/);
    // 64 KiB 안에 end_header 가 없으면 포기한다.
    const padded = `ply\nformat ascii 1.0\n${'comment x\n'.repeat(7000)}element vertex 1\nproperty float x\nend_header\n`;
    expect(() => scanPlyHeader(new TextEncoder().encode(padded))).toThrow(/64 KiB/);
  });
});

describe('readPlyIntProperty', () => {
  const labels = [-1, 0, 1, 2, 3, 4, 2, 1];

  it('reads a float-stored integer column out of a CloudCompare style file', async () => {
    const blob = binaryPly(CLOUD_COMPARE_PROPS, cloudCompareRows(labels));
    const parsed = await scanPlyHeaderFromBlob(blob);
    const column = await readPlyIntProperty(blob, parsed, 'scalar_instance_label');
    expect([...column.values]).toEqual(labels);
    expect(column.fractional).toBe(0);
    expect(column.outOfRange).toBe(0);
  });

  it('does not care where the property sits in the record', async () => {
    // 같은 데이터, 속성 순서만 뒤집은 파일 — 실측 62개 중 순서가 다른 파일이 있다.
    const swapped: Prop[] = [
      ...CLOUD_COMPARE_PROPS.slice(0, 9),
      CLOUD_COMPARE_PROPS[10],
      CLOUD_COMPARE_PROPS[9],
    ];
    const rows = cloudCompareRows(labels).map(row => [
      ...row.slice(0, 9),
      row[10],
      row[9],
    ]);
    const blob = binaryPly(swapped, rows);
    const parsed = await scanPlyHeaderFromBlob(blob);
    const column = await readPlyIntProperty(blob, parsed, 'scalar_instance_label');
    expect([...column.values]).toEqual(labels);
  });

  it('reads big endian bodies', async () => {
    const props: Prop[] = [
      {name: 'x', type: 'float'},
      {name: 'label', type: 'int'},
    ];
    const rows = labels.map((label, i) => [i, label]);
    const blob = binaryPly(props, rows, false);
    const parsed = await scanPlyHeaderFromBlob(blob);
    expect(parsed.format).toBe('binary_big_endian');
    const column = await readPlyIntProperty(blob, parsed, 'label');
    expect([...column.values]).toEqual(labels);
  });

  it('reads the label column CVP exports (property int label)', async () => {
    const props: Prop[] = [
      {name: 'x', type: 'float'},
      {name: 'y', type: 'float'},
      {name: 'z', type: 'float'},
      {name: 'red', type: 'uchar'},
      {name: 'green', type: 'uchar'},
      {name: 'blue', type: 'uchar'},
      {name: 'label', type: 'int'},
    ];
    const rows = labels.map((label, i) => [i, i, i, 1, 2, 3, label]);
    const blob = binaryPly(props, rows);
    const parsed = await scanPlyHeaderFromBlob(blob);
    const column = await readPlyIntProperty(blob, parsed, 'label');
    expect([...column.values]).toEqual(labels);
  });

  it('reads ascii bodies, skipping the elements before vertex', async () => {
    const props: Prop[] = [
      {name: 'x', type: 'float'},
      {name: 'label', type: 'int'},
    ];
    const rows = labels.map((label, i) => [i, label]);
    const blob = asciiPly(props, rows);
    const parsed = await scanPlyHeaderFromBlob(blob);
    const column = await readPlyIntProperty(blob, parsed, 'label');
    expect([...column.values]).toEqual(labels);
  });

  it('counts what it had to give up instead of hiding it', async () => {
    const props: Prop[] = [
      {name: 'x', type: 'float'},
      {name: 'value', type: 'double'},
    ];
    const rows = [
      [0, 1],
      [1, 2.5],
      [2, Number.NaN],
      [3, 4e18],
    ];
    const blob = binaryPly(props, rows);
    const parsed = await scanPlyHeaderFromBlob(blob);
    const column = await readPlyIntProperty(blob, parsed, 'value');
    expect([...column.values]).toEqual([1, 2, -1, -1]);
    expect(column.fractional).toBe(1);
    expect(column.outOfRange).toBe(1);
  });

  it('refuses a vertex with a list property, and an unknown name', async () => {
    const text = [
      'ply',
      'format ascii 1.0',
      'element vertex 1',
      'property float x',
      'property list uchar int extra',
      'end_header',
      '0 0',
      '',
    ].join('\n');
    const blob = new Blob([text]);
    const parsed = await scanPlyHeaderFromBlob(blob);
    await expect(readPlyIntProperty(blob, parsed, 'extra')).rejects.toThrow(/list/);

    const plain = binaryPly([{name: 'x', type: 'float'}], [[1]]);
    const plainHeader = await scanPlyHeaderFromBlob(plain);
    await expect(readPlyIntProperty(plain, plainHeader, 'label')).rejects.toThrow(
      /no property/
    );
  });

  it('throws when the body is shorter than the header promises', async () => {
    const blob = binaryPly([{name: 'label', type: 'int'}], [[1], [2], [3]]);
    const parsed = await scanPlyHeaderFromBlob(blob);
    const truncated = blob.slice(0, blob.size - 4);
    await expect(readPlyIntProperty(truncated, parsed, 'label')).rejects.toThrow(
      /shorter/
    );
  });
});
