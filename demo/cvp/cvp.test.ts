import {describe, expect, it} from 'vitest';

import type {
  AnnotationRow,
  ClassRow,
  Dimension,
  Guide,
  Sample,
} from '@cvprun/labeling-3d';

import {buildCvp, cvpFileName} from '~/cvp/build';
import {looksLikeCvp, parseCvpJson, parseCvpText} from '~/cvp/parse';
import {applyCvp, dimensionRows, guideRows} from '~/host/actions';
import {createStore, EMPTY_STATE, type DemoState} from '~/host/store';

function sample(id: string, name: string, over: Partial<Sample> = {}): Sample {
  return {
    id,
    dataset_id: 'local',
    name,
    sample_type: 'point_cloud',
    storage_key: name,
    mime_type: 'application/octet-stream',
    file_size: 3,
    width: null,
    height: null,
    duration: null,
    frame_count: null,
    metadata: {},
    status: 'unlabeled',
    created_by: 'local',
    created_at: 'c',
    updated_at: 'u',
    ...over,
  };
}

function cls(
  id: string,
  name: string,
  geometry_type: string,
  over: Partial<ClassRow> = {}
) {
  return {
    id,
    dataset_id: 'local',
    name,
    color: '#e5484d',
    geometry_type,
    hotkey: null,
    settings: {},
    sort_order: 0,
    created_at: 'c',
    updated_at: 'u',
    ...over,
  } satisfies ClassRow;
}

function row(
  sampleId: string,
  classId: string,
  geometry_type: string,
  geometry: unknown,
  over: Partial<AnnotationRow> = {}
): AnnotationRow {
  return {
    id: `${sampleId}-${geometry_type}`,
    sample_id: sampleId,
    class_id: classId,
    geometry_type,
    geometry,
    frame_index: null,
    track_id: null,
    is_locked: false,
    is_hidden: false,
    sort_order: 0,
    created_by: 'local',
    created_at: 'c',
    updated_at: 'u',
    ...over,
  };
}

const SKELETON = {
  nodes: ['nose', 'left_eye', 'right_eye'],
  edges: [
    [0, 1],
    [0, 2],
  ],
};

/** 3D 의 모든 도형. 키는 지오메트리 종류다. */
const GEOMETRIES: Record<string, unknown> = {
  cuboid: {position: [1, 2, 3], dimensions: [4, 5, 6], rotation: [0, 0, 0.5]},
  point_segmentation: {rle: '3,2,5', count: 7, instanceId: 2},
  polyline_3d: {
    points: [
      [0, 0, 0],
      [1, 1, 0],
      [2, 0, 1],
    ],
  },
  polygon_3d: {
    exterior: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
    ],
  },
  point_3d: {x: 7, y: 8, z: 9},
  keypoints_3d: {
    nodes: [
      {name: 'nose', x: 1, y: 2, z: 3, visibility: 2},
      {name: 'left_eye', x: 3, y: 4, z: 5, visibility: 1},
      {name: 'right_eye', x: 5, y: 6, z: 7, visibility: 0},
    ],
    edges: [
      [0, 1],
      [0, 2],
    ],
  },
  classification: {},
};

const SCAN = sample('s1', 'scan.ply');
const TILE = sample('s2', 'tile.laz');
const CLASSES: ClassRow[] = Object.keys(GEOMETRIES).map((g, i) =>
  cls(`c-${g}`, g, g, {
    sort_order: i,
    hotkey: String(i + 1),
    settings: g === 'keypoints_3d' ? {skeleton: SKELETON} : {},
  })
);
const ANNOTATIONS: Record<string, AnnotationRow[]> = {
  s1: Object.entries(GEOMETRIES).map(([g, geometry]) =>
    row('s1', `c-${g}`, g, geometry, {
      is_locked: g === 'point_3d',
      is_hidden: g === 'polyline_3d',
    })
  ),
  s2: [row('s2', 'c-cuboid', 'cuboid', GEOMETRIES.cuboid, {track_id: 'track-1'})],
};
const DIMENSIONS: Record<string, Dimension[]> = {
  s1: dimensionRows('s1', [
    {
      kind: 'aligned',
      geometry: {
        points: [
          [0, 0, 0],
          [3, 4, 0],
        ],
        plane: 'xy',
        offset: 0.5,
        textOffset: [0.3, 0.1],
        gap: 0.05,
      },
      label: 'diagonal',
    },
    {
      kind: 'axis',
      geometry: {
        points: [
          [0, 0, 0],
          [0, 0, 2],
        ],
        plane: 'yz',
        offset: -0.2,
        axis: 'z',
      },
      is_hidden: true,
    },
    {
      kind: 'angle',
      geometry: {
        points: [
          [1, 0, 0],
          [0, 0, 0],
          [0, 1, 0],
        ],
        plane: 'xy',
        offset: 1,
      },
      is_locked: true,
    },
  ]),
};
const GUIDES: Record<string, Guide[]> = {
  s1: guideRows('s1', [
    {kind: 'axis', geometry: {points: [[1, 1, 1]], axis: 'y'}, label: 'pole'},
    {
      kind: 'segment',
      geometry: {
        points: [
          [0, 0, 0],
          [5, 5, 0],
        ],
        infinite: true,
      },
    },
  ]),
};
const NOW = new Date('2026-12-03T00:00:00Z');
const SOURCE = {
  samples: [SCAN, TILE],
  classes: CLASSES,
  annotations: ANNOTATIONS,
  dimensions: DIMENSIONS,
  guides: GUIDES,
};

describe('buildCvp', () => {
  it('writes samples, classes with settings, and dimensions and guides by sample name', () => {
    const cvp = buildCvp(SOURCE, {now: NOW});
    expect(cvp).toMatchObject({
      version: '1.0',
      exported_at: '2026-12-03T00:00:00.000Z',
      dataset: {id: 'local', name: 'cvp-labeling-3d'},
    });
    expect(cvp.samples).toEqual([
      {
        id: 's1',
        name: 'scan.ply',
        storage_key: 'scan.ply',
        mime_type: 'application/octet-stream',
        width: null,
        height: null,
        sample_type: 'point_cloud',
      },
      expect.objectContaining({name: 'tile.laz', sample_type: 'point_cloud'}),
    ]);
    expect(cvp.classes.find(c => c.name === 'keypoints_3d')).toMatchObject({
      geometry_type: 'keypoints_3d',
      settings: {skeleton: SKELETON},
      hotkey: '6',
    });
    expect(cvp.annotations).toHaveLength(Object.keys(GEOMETRIES).length + 1);
    // 치수선 · 가이드가 없는 샘플은 싣지 않는다.
    expect(Object.keys(cvp.x_labeling_3d)).toEqual(['scan.ply']);
    expect(cvp.x_labeling_3d['scan.ply'].dimensions[0]).toEqual({
      kind: 'aligned',
      geometry: DIMENSIONS.s1[0].geometry,
      label: 'diagonal',
      is_hidden: false,
      is_locked: false,
    });
    expect(cvp.x_labeling_3d['scan.ply'].guides).toHaveLength(2);
  });

  it('writes one sample only when asked', () => {
    const cvp = buildCvp(SOURCE, {sampleId: 's2', now: NOW});
    expect(cvp.samples.map(s => s.name)).toEqual(['tile.laz']);
    expect(cvp.annotations.map(a => a.track_id)).toEqual(['track-1']);
    expect(cvp.x_labeling_3d).toEqual({});
  });

  it('names the download after the sample', () => {
    expect(cvpFileName()).toBe('cvp.json');
    expect(cvpFileName('tile.laz')).toBe('tile.cvp.json');
  });
});

describe('CVP round trip', () => {
  it('reads back every 3D shape, the dimensions and the guides', () => {
    const text = JSON.stringify(buildCvp(SOURCE, {now: NOW}));
    const store = createStore<DemoState>({...EMPTY_STATE, samples: [SCAN, TILE]});
    const result = applyCvp(store, parseCvpText(text));
    expect(result).toEqual({
      samples: 2,
      annotations: Object.keys(GEOMETRIES).length + 1,
      extras: 5,
      classes: CLASSES.length,
      unmatched: 0,
      invalid: 0,
    });

    const state = store.getState();
    const nameOf = new Map(state.classes.map(c => [c.id, c.name]));
    const strip = (r: AnnotationRow) => ({
      class: nameOf.get(r.class_id),
      geometry_type: r.geometry_type,
      geometry: r.geometry,
      frame_index: r.frame_index,
      track_id: r.track_id,
      is_locked: r.is_locked,
      is_hidden: r.is_hidden,
    });
    const original = (id: string) =>
      ANNOTATIONS[id].map(r => ({
        ...strip(r),
        class: CLASSES.find(c => c.id === r.class_id)?.name,
      }));
    expect(state.annotations.s1.map(strip)).toEqual(original('s1'));
    expect(state.annotations.s2.map(strip)).toEqual(original('s2'));

    const keypoints = state.classes.find(c => c.name === 'keypoints_3d');
    expect(keypoints).toMatchObject({
      geometry_type: 'keypoints_3d',
      settings: {skeleton: SKELETON},
      hotkey: '6',
    });

    const side = (r: Dimension | Guide) => ({
      kind: r.kind,
      geometry: r.geometry,
      label: r.label,
      is_hidden: r.is_hidden,
      is_locked: r.is_locked,
      sort_order: r.sort_order,
    });
    expect(state.dimensions.s1.map(side)).toEqual(DIMENSIONS.s1.map(side));
    expect(state.guides.s1.map(side)).toEqual(GUIDES.s1.map(side));
    expect(state.dimensions.s2).toBeUndefined();
    expect(state.loadRevision).toBe(1);
  });

  it('keeps a class without a hotkey and gives one to a class from labeling', () => {
    const store = createStore<DemoState>({...EMPTY_STATE, samples: [SCAN]});
    applyCvp(
      store,
      parseCvpJson({
        classes: [
          {name: 'none', hotkey: null},
          {name: 'labeling', color: '#123456'},
        ],
        annotations: [
          {
            sample_name: 'scan.ply',
            class_name: 'none',
            geometry_type: 'cuboid',
            geometry: {},
          },
          {
            sample_name: 'scan.ply',
            class_name: 'labeling',
            geometry_type: 'cuboid',
            geometry: {},
          },
        ],
      })
    );
    expect(store.getState().classes.map(c => [c.name, c.hotkey])).toEqual([
      ['none', null],
      ['labeling', '1'],
    ]);
  });

  it('keeps existing classes and counts labels without a sample', () => {
    const text = JSON.stringify(buildCvp(SOURCE, {now: NOW}));
    const existing = cls('mine', 'cuboid', 'cuboid', {color: '#000000'});
    const store = createStore<DemoState>({
      ...EMPTY_STATE,
      samples: [TILE],
      classes: [existing],
    });
    const result = applyCvp(store, parseCvpText(text));
    expect(result.unmatched).toBe(Object.keys(GEOMETRIES).length);
    expect(result.extras).toBe(0);
    expect(result.classes).toBe(0);
    expect(store.getState().annotations.s2.every(r => r.class_id === 'mine')).toBe(
      true
    );
  });
});

describe('parseCvpJson', () => {
  it('ignores unknown fields and reports bad lines', () => {
    const parsed = parseCvpJson({
      classes: [{name: 'a', color: 'red', settings: [1], hotkey: 'x', extra: 1}],
      samples: [{name: 'empty.ply'}],
      annotations: [
        {
          sample_name: 'x.ply',
          class_name: 'a',
          geometry_type: 'point_3d',
          geometry: {x: 1, y: 2, z: 3},
        },
        {sample_name: 'x.ply', class_name: 'a', geometry_type: 'point_3d'},
        'junk',
      ],
      x_labeling_3d: {
        'x.ply': {
          dimensions: [
            {kind: 'radius', geometry: {}},
            {kind: 'aligned', geometry: {points: [], plane: 'xy', offset: 0}},
          ],
          guides: [{kind: 'axis'}],
          extra: 1,
        },
        'y.ply': 'junk',
      },
    });
    expect(parsed.classHints).toEqual({a: {}});
    expect(
      parseCvpJson({classes: [{name: 'b', hotkey: null}], annotations: []}).classHints
    ).toEqual({b: {hotkey: null}});
    expect(parsed.samples.map(s => [s.name, s.items.length])).toEqual([
      ['empty.ply', 0],
      ['x.ply', 1],
    ]);
    expect(parsed.extras).toEqual({
      'x.ply': {
        dimensions: [
          {
            kind: 'aligned',
            geometry: {points: [], plane: 'xy', offset: 0},
            label: null,
            is_hidden: false,
            is_locked: false,
          },
        ],
        guides: [],
      },
    });
    expect(parsed.diagnostics).toEqual([
      {code: 'badItem'},
      {code: 'badItem'},
      {code: 'badItem'},
      {code: 'badItem'},
    ]);
  });

  it('tells a manifest from other JSON', () => {
    expect(looksLikeCvp({annotations: []})).toBe(true);
    expect(looksLikeCvp({images: []})).toBe(false);
    expect(parseCvpText('{').diagnostics[0].code).toBe('manifestInvalid');
  });
});
