import {describe, expect, it} from 'vitest';

import {loadPointCloud} from '@/lib/point-cloud-load';
import {readPlyIntProperty, scanPlyHeaderFromBlob} from '@/lib/point-cloud-ply-header';

type ScalarType = 'float' | 'uchar' | 'int';

const SIZES: Record<ScalarType, number> = {float: 4, uchar: 1, int: 4};

interface Prop {
  name: string;
  type: ScalarType;
}

/** 테스트용 binary_little_endian PLY. */
function binaryPly(props: readonly Prop[], rows: readonly number[][]): ArrayBuffer {
  const lines = [
    'ply',
    'format binary_little_endian 1.0',
    `element vertex ${rows.length}`,
  ];
  for (const prop of props) {
    lines.push(`property ${prop.type} ${prop.name}`);
  }
  lines.push('end_header', '');
  const head = new TextEncoder().encode(lines.join('\n'));
  const stride = props.reduce((sum, prop) => sum + SIZES[prop.type], 0);
  const out = new Uint8Array(head.length + stride * rows.length);
  out.set(head, 0);
  const view = new DataView(out.buffer, head.length);
  rows.forEach((row, index) => {
    let offset = index * stride;
    props.forEach((prop, column) => {
      if (prop.type === 'float') {
        view.setFloat32(offset, row[column], true);
      } else if (prop.type === 'int') {
        view.setInt32(offset, row[column], true);
      } else {
        view.setUint8(offset, row[column]);
      }
      offset += SIZES[prop.type];
    });
  });
  return out.buffer;
}

const CLOUD_COMPARE: Prop[] = [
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

const LABELS = [-1, 0, 1, 2, 3, 4];

function cloudCompareRows(): number[][] {
  return LABELS.map((label, index) => [
    index,
    index,
    index,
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

describe('loadPointCloud with PLY', () => {
  it('keeps every non-standard scalar property the header declares', async () => {
    // Before this, the loader named three intensity spellings and dropped
    // everything else, so a CloudCompare export lost its labels at parse time.
    const cloud = await loadPointCloud(
      binaryPly(CLOUD_COMPARE, cloudCompareRows()),
      'scan.ply'
    );
    expect(cloud.count).toBe(6);
    expect(cloud.labelFields?.map(f => f.name)).toEqual([
      'scalar_instance_label',
      'scalar_Original_cloud_index',
    ]);
    const label = cloud.labelFields?.[0];
    expect([...(label?.values ?? [])]).toEqual(LABELS);
    expect(label?.kind).toBe('instance');
    expect(cloud.labelFields?.[1].kind).toBe('index');
    // The default field feeds the older `classification` consumers.
    expect([...(cloud.classification ?? [])]).toEqual(LABELS);
  });

  it('does not care what order the properties sit in', async () => {
    const swapped = [...CLOUD_COMPARE.slice(0, 9), CLOUD_COMPARE[10], CLOUD_COMPARE[9]];
    const rows = cloudCompareRows().map(row => [...row.slice(0, 9), row[10], row[9]]);
    const cloud = await loadPointCloud(binaryPly(swapped, rows), 'scan.ply');
    expect(cloud.labelFields?.map(f => f.name)).toEqual([
      'scalar_Original_cloud_index',
      'scalar_instance_label',
    ]);
    expect([...(cloud.classification ?? [])]).toEqual(LABELS);
  });

  it('round-trips the label column CVP exports (property int label)', async () => {
    const props: Prop[] = [
      {name: 'x', type: 'float'},
      {name: 'y', type: 'float'},
      {name: 'z', type: 'float'},
      {name: 'red', type: 'uchar'},
      {name: 'green', type: 'uchar'},
      {name: 'blue', type: 'uchar'},
      {name: 'label', type: 'int'},
    ];
    const rows = LABELS.map((label, i) => [i, i, i, 1, 2, 3, label]);
    const cloud = await loadPointCloud(binaryPly(props, rows), 'exported.ply');
    expect(cloud.labelFields?.map(f => f.name)).toEqual(['label']);
    expect([...(cloud.labelFields?.[0].values ?? [])]).toEqual(LABELS);
    expect(cloud.labelFields?.[0].kind).toBe('semantic');
  });

  it('reports a fractional column instead of silently dropping it', async () => {
    const props: Prop[] = [
      {name: 'x', type: 'float'},
      {name: 'y', type: 'float'},
      {name: 'z', type: 'float'},
      {name: 'scalar_curvature', type: 'float'},
    ];
    const rows = [
      [0, 0, 0, 0.25],
      [1, 1, 1, 0.5],
    ];
    const cloud = await loadPointCloud(binaryPly(props, rows), 'scan.ply');
    expect(cloud.labelFields).toEqual([]);
    expect(cloud.labelFieldRejections).toEqual([
      {name: 'scalar_curvature', reason: 'fractional', detail: '0.25'},
    ]);
    expect(cloud.classification).toBeNull();
  });

  it('leaves intensity where it was', async () => {
    const props: Prop[] = [
      {name: 'x', type: 'float'},
      {name: 'y', type: 'float'},
      {name: 'z', type: 'float'},
      {name: 'scalar_intensity', type: 'float'},
    ];
    const rows = [
      [0, 0, 0, 12],
      [1, 1, 1, 34],
    ];
    const cloud = await loadPointCloud(binaryPly(props, rows), 'scan.ply');
    expect([...(cloud.intensity ?? [])]).toEqual([12, 34]);
    // Intensity is not a label candidate.
    expect(cloud.labelFields).toEqual([]);
  });
});

describe('label round trip', () => {
  it('gives the thin reader and PLYLoader the same point order', async () => {
    // The RLE is positional, so the two paths must agree point for point:
    // the dialog builds its histogram from one and the editor paints from the
    // other.
    const labels = [3, 1, 4, 1, 5, 9, 2, 6];
    const buffer = binaryPly(
      CLOUD_COMPARE,
      labels.map((label, index) => [
        index,
        index,
        index,
        1,
        2,
        3,
        0,
        0,
        1,
        label,
        index,
      ])
    );
    const cloud = await loadPointCloud(buffer, 'scan.ply');
    const blob = new Blob([buffer]);
    const header = await scanPlyHeaderFromBlob(blob);
    const column = await readPlyIntProperty(blob, header, 'scalar_instance_label');
    expect([...column.values]).toEqual([...(cloud.labelFields?.[0].values ?? [])]);
    expect([...column.values]).toEqual(labels);
  });
});
