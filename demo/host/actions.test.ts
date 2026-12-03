import {afterEach, describe, expect, it, vi} from 'vitest';

import {
  addPointClouds,
  classGeometryUsage,
  clearAll,
  closeSample,
  createClass,
  deleteOctree,
  deleteTexture,
  markExported,
  openSample,
  replaceAnnotations,
  replaceDimensions,
  replaceGuides,
  setOctree,
  setTexture,
  updateClass,
  updateSample,
} from '~/host/actions';
import {createStore, EMPTY_STATE, type DemoState} from '~/host/store';

function storeWith(names: string[]) {
  const store = createStore<DemoState>(EMPTY_STATE);
  addPointClouds(
    store,
    names.map(name => new File(['x'], name))
  );
  return store;
}

const CUBOID = {position: [0, 0, 0], dimensions: [1, 1, 1], rotation: [0, 0, 0]};

describe('demo actions', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens and closes samples, ignoring unknown ids', () => {
    const store = storeWith(['a.ply', 'b.ply']);
    const [a] = store.getState().samples;
    expect(store.getState().openSampleId).toBeNull();
    openSample(store, a.id);
    expect(store.getState().openSampleId).toBe(a.id);
    openSample(store, 'nope');
    expect(store.getState().openSampleId).toBe(a.id);
    closeSample(store);
    expect(store.getState().openSampleId).toBeNull();
  });

  it('saves the rows the editor sends and marks unexported work', () => {
    const store = storeWith(['a.ply']);
    const [a] = store.getState().samples;
    const rows = replaceAnnotations(store, a.id, [
      {classId: 'c', geometryType: 'point_3d', geometry: {x: 1, y: 2, z: 3}},
      {
        classId: 'c',
        geometryType: 'cuboid',
        geometry: CUBOID,
        frameIndex: 3,
        trackId: 't',
        isLocked: true,
      },
    ]);
    expect(
      rows.map(r => [r.sort_order, r.sample_id, r.frame_index, r.track_id])
    ).toEqual([
      [0, a.id, null, null],
      [1, a.id, 3, 't'],
    ]);
    expect(rows[1]).toMatchObject({
      is_locked: true,
      is_hidden: false,
      created_by: 'local',
    });
    const state = store.getState();
    expect(state.annotations[a.id]).toBe(rows);
    expect(state.samples[0].updated_at > a.updated_at).toBe(true);
    expect(state.dirtySinceExport).toBe(true);
    markExported(store);
    expect(store.getState().dirtySinceExport).toBe(false);
    expect(() => replaceAnnotations(store, 'nope', [])).toThrow();
  });

  it('creates and updates classes with unique names', () => {
    const store = createStore<DemoState>(EMPTY_STATE);
    const person = createClass(store, {
      name: ' person ',
      geometryType: 'keypoints_3d',
      hotkey: '1',
      settings: {skeleton: {nodes: ['a'], edges: []}},
    });
    if (typeof person === 'string') throw new Error(person);
    expect(person).toMatchObject({
      name: 'person',
      geometry_type: 'keypoints_3d',
      hotkey: '1',
      sort_order: 0,
      settings: {skeleton: {nodes: ['a'], edges: []}},
    });
    expect(createClass(store, {name: 'PERSON'})).toBe('duplicateName');
    expect(createClass(store, {name: '  '})).toBe('emptyName');
    const car = createClass(store, {name: 'car'});
    if (typeof car === 'string') throw new Error(car);
    expect(car).toMatchObject({geometry_type: 'any', hotkey: null, sort_order: 1});

    expect(updateClass(store, car.id, {name: 'Person'})).toBe('duplicateName');
    expect(updateClass(store, car.id, {color: '#00ff00', hotkey: '2'})).toBeNull();
    expect(store.getState().classes[1]).toMatchObject({
      name: 'car',
      color: '#00ff00',
      hotkey: '2',
    });
  });

  it('counts class usage by geometry', () => {
    const store = storeWith(['a.ply', 'b.ply']);
    const [a, b] = store.getState().samples;
    replaceAnnotations(store, a.id, [
      {classId: 'c', geometryType: 'polygon_3d', geometry: {exterior: []}},
      {classId: 'c', geometryType: 'polygon_3d', geometry: {exterior: []}},
    ]);
    replaceAnnotations(store, b.id, [
      {classId: 'c', geometryType: 'cuboid', geometry: CUBOID},
      {classId: 'other', geometryType: 'point_3d', geometry: {x: 0, y: 0, z: 0}},
    ]);
    expect(classGeometryUsage(store.getState().annotations, 'c')).toEqual({
      polygon_3d: 2,
      cuboid: 1,
    });
  });

  it('adds point clouds as samples with the upload fields of labeling', () => {
    const store = createStore<DemoState>(EMPTY_STATE);
    const result = addPointClouds(store, [
      new File(['ply'], 'a.ply'),
      new File(['x,y,z'], 'b.csv', {type: 'text/csv'}),
      new File(['dup'], 'A.PLY'),
    ]);
    expect(result).toEqual({added: 2, duplicates: ['A.PLY']});
    const [a, b] = store.getState().samples;
    expect(a).toMatchObject({
      name: 'a.ply',
      sample_type: 'point_cloud',
      storage_key: 'a.ply',
      mime_type: 'application/octet-stream',
      file_size: 3,
      width: null,
      height: null,
      duration: null,
      frame_count: null,
      metadata: {},
      status: 'unlabeled',
    });
    expect(b.mime_type).toBe('text/csv');
    expect(store.getState().files[a.id].name).toBe('a.ply');
  });

  it('saves dimensions and guides apart from the annotations', () => {
    const store = storeWith(['a.ply']);
    const [a] = store.getState().samples;
    const dims = replaceDimensions(store, a.id, [
      {
        kind: 'aligned',
        geometry: {
          points: [
            [0, 0, 0],
            [1, 0, 0],
          ],
          plane: 'xy',
          offset: 0.5,
        },
        label: 'width',
      },
    ]);
    const guides = replaceGuides(store, a.id, [
      {kind: 'axis', geometry: {points: [[0, 0, 0]], axis: 'z'}, is_locked: true},
    ]);
    expect(dims[0]).toMatchObject({
      sample_id: a.id,
      kind: 'aligned',
      label: 'width',
      frame_index: null,
      is_hidden: false,
      sort_order: 0,
    });
    expect(guides[0]).toMatchObject({kind: 'axis', label: null, is_locked: true});
    expect(store.getState().dimensions[a.id]).toBe(dims);
    expect(store.getState().guides[a.id]).toBe(guides);
    expect(store.getState().annotations[a.id]).toBeUndefined();
    expect(store.getState().dirtySinceExport).toBe(true);
    expect(() => replaceGuides(store, 'nope', [])).toThrow();
  });

  it('merges the sample metadata the editor sends', () => {
    const store = storeWith(['a.ply']);
    const [a] = store.getState().samples;
    const updated = updateSample(store, a.id, {metadata: {up: 'z'}});
    expect(updated.metadata).toEqual({up: 'z'});
    expect(updated.updated_at > a.updated_at).toBe(true);
    expect(store.getState().samples[0]).toBe(updated);
  });

  it('attaches and removes a texture with a new storage key each time', () => {
    const store = storeWith(['a.ply']);
    const [a] = store.getState().samples;
    updateSample(store, a.id, {metadata: {up: 'z'}});
    const png = new File(['png'], 'photo.png', {type: 'image/png'});
    const first = setTexture(store, a.id, png);
    expect(first.metadata).toMatchObject({
      up: 'z',
      texture: {name: 'photo.png', mime_type: 'image/png', file_size: 3},
    });
    const second = setTexture(store, a.id, png);
    const key = (s: typeof first) =>
      (s.metadata.texture as {storage_key: string}).storage_key;
    expect(key(second)).not.toBe(key(first));
    expect(store.getState().textures[a.id]).toBe(png);

    const removed = deleteTexture(store, a.id);
    expect(removed.metadata).toEqual({up: 'z'});
    expect(store.getState().textures[a.id]).toBeUndefined();
  });

  it('keeps a built octree behind a blob address and frees it', () => {
    let n = 0;
    const create = vi.fn(() => `blob:octree-${++n}`);
    const revoke = vi.fn();
    vi.stubGlobal(
      'URL',
      Object.assign(URL, {createObjectURL: create, revokeObjectURL: revoke})
    );
    const store = storeWith(['a.laz', 'b.laz']);
    const [a, b] = store.getState().samples;
    const info = {pointCount: 1600, nodeCount: 3, span: 40};
    const withOctree = setOctree(store, a.id, new Blob(['cvpo']), info);
    expect(withOctree.metadata.octree).toMatchObject({
      format: 'cvpo',
      point_count: 1600,
      node_count: 3,
      span: 40,
      file_size: 4,
    });
    expect(store.getState().octrees[a.id].url).toBe('blob:octree-1');

    // 다시 만들면 앞의 주소를 돌려준다.
    setOctree(store, a.id, new Blob(['cvpo2']), info);
    expect(revoke).toHaveBeenCalledWith('blob:octree-1');
    expect(deleteOctree(store, a.id).metadata.octree).toBeUndefined();
    expect(revoke).toHaveBeenCalledWith('blob:octree-2');
    expect(store.getState().octrees[a.id]).toBeUndefined();

    setOctree(store, b.id, new Blob(['cvpo']), info);
    clearAll(store);
    expect(revoke).toHaveBeenCalledWith('blob:octree-3');
    expect(store.getState()).toEqual({...EMPTY_STATE, loadRevision: 1});
  });
});
