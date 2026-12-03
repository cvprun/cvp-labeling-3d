import {describe, expect, it} from 'vitest';

import {
  candidateLabelPropertyNames,
  defaultLabelMapping,
  histogramLabels,
  inferLabelFieldKind,
  instanceItems,
  isRejection,
  LABEL_FIELD_MAX_DISTINCT,
  labelFieldFromColumn,
  mergeHistograms,
  MAX_INSTANCE_ID,
  pickDefaultLabelField,
  semanticItems,
  toLabelField,
} from '@/lib/point-cloud-label-fields';
import type {PointLabelField} from '@/lib/point-cloud-parse';
import type {PlyProperty} from '@/lib/point-cloud-ply-header';
import {rleToMask} from '@/lib/point-cloud-segmentation';

function field(name: string, values: number[]): PointLabelField {
  const built = toLabelField(name, values, values.length);
  if (isRejection(built)) {
    throw new Error(`${name}: ${built.reason}`);
  }
  return built;
}

describe('toLabelField', () => {
  it('takes integers stored as float, because that is how the tools write them', () => {
    // CloudCompare declares `property float scalar_instance_label` and puts
    // -1..4 in it. Judging by the declared type would reject the real files.
    const built = toLabelField('scalar_instance_label', [-1, 0, 1, 2, 3, 4], 6);
    expect(isRejection(built)).toBe(false);
    if (isRejection(built)) return;
    expect([...built.values]).toEqual([-1, 0, 1, 2, 3, 4]);
    expect(built.distinct).toBe(6);
    expect(built.kind).toBe('instance');
  });

  it('folds non-finite values into -1 rather than failing', () => {
    const built = toLabelField(
      'label',
      [1, Number.NaN, 2, Number.POSITIVE_INFINITY],
      4
    );
    expect(isRejection(built)).toBe(false);
    if (isRejection(built)) return;
    expect([...built.values]).toEqual([1, -1, 2, -1]);
    expect(built.distinct).toBe(3);
  });

  it('rejects a fractional column and says so', () => {
    const built = toLabelField('scalar_curvature', [0.5, 1, 2], 3);
    expect(built).toMatchObject({name: 'scalar_curvature', reason: 'fractional'});
  });

  it('rejects a column with more distinct values than the dialog can show', () => {
    const many = Array.from({length: LABEL_FIELD_MAX_DISTINCT + 1}, (_, i) => i);
    expect(toLabelField('id', many, many.length)).toMatchObject({
      reason: 'tooManyDistinct',
    });
    const exactly = Array.from({length: LABEL_FIELD_MAX_DISTINCT}, (_, i) => i);
    expect(isRejection(toLabelField('id', exactly, exactly.length))).toBe(false);
  });

  it('rejects a column that does not have one value per point', () => {
    expect(toLabelField('label', [1, 2], 3)).toMatchObject({
      reason: 'countMismatch',
      detail: '2 / 3',
    });
  });

  it('rejects a value outside Int32', () => {
    expect(toLabelField('label', [4e18], 1)).toMatchObject({reason: 'outOfRange'});
  });
});

describe('labelFieldFromColumn', () => {
  it('reuses the counts the thin PLY reader already made', () => {
    const built = labelFieldFromColumn('label', {
      values: Int32Array.from([0, 1, 1, 2]),
      fractional: 0,
      outOfRange: 0,
    });
    expect(isRejection(built)).toBe(false);
    if (isRejection(built)) return;
    expect(built.distinct).toBe(3);
    expect(built.kind).toBe('semantic');
  });

  it('carries the complaints from the reader through', () => {
    expect(
      labelFieldFromColumn('scalar_dist', {
        values: Int32Array.from([1, 2]),
        fractional: 2,
        outOfRange: 0,
      })
    ).toMatchObject({reason: 'fractional'});
    expect(
      labelFieldFromColumn('big', {
        values: Int32Array.from([1]),
        fractional: 0,
        outOfRange: 1,
      })
    ).toMatchObject({reason: 'outOfRange'});
  });
});

describe('inferLabelFieldKind', () => {
  it('reads instance before semantic, so instance_label is an instance field', () => {
    // The name hits both hint lists. In the measured files the values line up
    // 1:1 with the merged source scans, which is an instance, not a class.
    expect(inferLabelFieldKind('scalar_instance_label', 6)).toBe('instance');
    expect(inferLabelFieldKind('instance', 4)).toBe('instance');
    expect(inferLabelFieldKind('objectId', 9)).toBe('instance');
  });

  it('marks merge and scan bookkeeping as an index, not a label', () => {
    expect(inferLabelFieldKind('scalar_Original_cloud_index', 4)).toBe('index');
    expect(inferLabelFieldKind('point_source_id', 3)).toBe('index');
    expect(inferLabelFieldKind('scan_id', 3)).toBe('index');
  });

  it('reads the usual class spellings as semantic', () => {
    for (const name of [
      'classification',
      'class',
      'label',
      'labels',
      'segment',
      'semantic',
      'category',
      'scalar_label',
    ]) {
      expect(inferLabelFieldKind(name, 5)).toBe('semantic');
    }
  });

  it('falls back to cardinality when the name says nothing', () => {
    expect(inferLabelFieldKind('field_a', 10)).toBe('semantic');
    expect(inferLabelFieldKind('field_a', 200)).toBe('instance');
  });
});

describe('candidateLabelPropertyNames', () => {
  it('keeps everything that is not geometry, colour, normal, uv or intensity', () => {
    const properties: PlyProperty[] = [
      {name: 'x', type: 'float'},
      {name: 'y', type: 'float'},
      {name: 'z', type: 'float'},
      {name: 'red', type: 'uchar'},
      {name: 'nx', type: 'float'},
      {name: 'scalar_intensity', type: 'float'},
      {name: 'scalar_instance_label', type: 'float'},
      {name: 'scalar_Original_cloud_index', type: 'float'},
      {name: 'vertex_indices', type: 'list'},
    ];
    expect(candidateLabelPropertyNames(properties)).toEqual([
      'scalar_instance_label',
      'scalar_Original_cloud_index',
    ]);
  });
});

describe('pickDefaultLabelField', () => {
  it('prefers the label over the merge index', () => {
    const fields = [
      field('scalar_Original_cloud_index', [0, 1, 2]),
      field('scalar_instance_label', [1, 2, 3]),
    ];
    expect(pickDefaultLabelField(fields)?.name).toBe('scalar_instance_label');
  });

  it('prefers classification over label', () => {
    const fields = [field('label', [1, 2]), field('classification', [3, 4])];
    expect(pickDefaultLabelField(fields)?.name).toBe('classification');
  });

  it('still offers an index field when that is all there is', () => {
    const fields = [field('scalar_Original_cloud_index', [0, 1])];
    expect(pickDefaultLabelField(fields)?.name).toBe('scalar_Original_cloud_index');
    expect(pickDefaultLabelField([])).toBeNull();
  });
});

describe('histogramLabels / mergeHistograms', () => {
  it('counts per value, ascending', () => {
    expect(histogramLabels([2, -1, 2, 0, 2])).toEqual([
      {value: -1, count: 1},
      {value: 0, count: 1},
      {value: 2, count: 3},
    ]);
  });

  it('unions two files by summing the counts', () => {
    expect(
      mergeHistograms(
        [
          {value: 0, count: 2},
          {value: 1, count: 1},
        ],
        [
          {value: 1, count: 4},
          {value: 3, count: 1},
        ]
      )
    ).toEqual([
      {value: 0, count: 2},
      {value: 1, count: 5},
      {value: 3, count: 1},
    ]);
  });
});

describe('defaultLabelMapping', () => {
  it('skips everything it is not sure about, positional guessing included', () => {
    // The old default mapped the i-th value to the i-th class, so re-ordering
    // the classes silently relabelled whole batches.
    const mapping = defaultLabelMapping(histogramLabels([-1, 0, 1, 2]), undefined, [
      {id: 'class-a'},
      {id: 'class-b'},
      {id: 'class-c'},
      {id: 'class-d'},
    ]);
    expect(mapping).toEqual({'-1': null, 0: null, 1: null, 2: null});
  });

  it('keeps a remembered class, drops one that no longer exists', () => {
    const mapping = defaultLabelMapping(
      histogramLabels([1, 2]),
      {1: 'class-a', 2: 'class-gone'},
      [{id: 'class-a'}]
    );
    expect(mapping).toEqual({1: 'class-a', 2: null});
  });
});

describe('semanticItems', () => {
  it('makes one mask per mapped value and round-trips through the RLE', () => {
    const values = [0, 1, 1, 2, 0];
    const items = semanticItems(values, {0: 'cls-0', 1: 'cls-1', 2: null});
    expect(items).toHaveLength(2);
    expect(items.map(item => item.classId)).toEqual(['cls-0', 'cls-1']);
    for (const item of items) {
      expect(item.geometryType).toBe('point_segmentation');
    }
    const first = items[0].geometry as {rle: string; count: number};
    expect([...rleToMask(first.rle, first.count)]).toEqual([1, 0, 0, 0, 1]);
    const second = items[1].geometry as {rle: string; count: number};
    expect([...rleToMask(second.rle, second.count)]).toEqual([0, 1, 1, 0, 0]);
  });

  it('writes nothing when nothing is mapped', () => {
    expect(semanticItems([1, 2], {1: null, 2: null})).toEqual([]);
  });
});

describe('instanceItems', () => {
  it('treats 0 and negatives as unlabelled by default', () => {
    const {items, dropped} = instanceItems([-1, 0, 1, 1, 2], 'cls-1');
    expect(dropped).toBe(0);
    expect(
      items.map(item => (item.geometry as {instanceId?: number}).instanceId)
    ).toEqual([1, 2]);
    expect(new Set(items.map(item => item.classId))).toEqual(new Set(['cls-1']));
    const first = items[0].geometry as {rle: string; count: number};
    expect([...rleToMask(first.rle, first.count)]).toEqual([0, 0, 1, 1, 0]);
  });

  it('shifts every value when 0 is wanted, because 0 means "no instance"', () => {
    const {items} = instanceItems([0, 1, 2], 'cls-1', {includeZero: true});
    expect(
      items.map(item => (item.geometry as {instanceId?: number}).instanceId)
    ).toEqual([1, 2, 3]);
  });

  it('counts the ids it had to drop instead of clamping them to 0', () => {
    const {items, dropped} = instanceItems([1, MAX_INSTANCE_ID + 1], 'cls-1');
    expect(items).toHaveLength(1);
    expect(dropped).toBe(1);
  });
});
