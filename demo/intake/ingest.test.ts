import {describe, expect, it} from 'vitest';

import {buildCvp} from '~/cvp/build';
import {createClass, replaceAnnotations, replaceDimensions} from '~/host/actions';
import {createStore, EMPTY_STATE, type DemoState} from '~/host/store';
import {ingestFiles} from '~/intake/ingest';

function ply(name: string) {
  return new File(['ply'], name);
}

const CUBOID = {
  position: [1, 2, 3] as [number, number, number],
  dimensions: [4, 5, 6] as [number, number, number],
  rotation: [0, 0, 0.5] as [number, number, number],
};

describe('ingestFiles', () => {
  it('adds point clouds as samples and skips other files', async () => {
    const store = createStore<DemoState>(EMPTY_STATE);
    const summary = await ingestFiles(store, [
      ply('a.ply'),
      new File(['x y z'], 'b.xyz'),
      new File(['png'], 'photo.png'),
    ]);
    expect(summary).toMatchObject({added: 2, duplicates: [], cvp: null});
    expect(summary.skipped).toEqual([{file: 'photo.png', reason: 'unsupported'}]);
    expect(store.getState().samples.map(s => [s.name, s.sample_type])).toEqual([
      ['a.ply', 'point_cloud'],
      ['b.xyz', 'point_cloud'],
    ]);
  });

  it('adds each loose point cloud as its own single-cloud sample', async () => {
    const store = createStore<DemoState>(EMPTY_STATE);
    const summary = await ingestFiles(store, [
      ply('000.ply'),
      ply('001.ply'),
      ply('002.ply'),
    ]);
    expect(summary.added).toBe(3);
    expect(
      store.getState().samples.map(s => [s.name, s.frame_count, s.metadata])
    ).toEqual([
      ['000.ply', null, {}],
      ['001.ply', null, {}],
      ['002.ply', null, {}],
    ]);
  });

  it('skips names already in use', async () => {
    const store = createStore<DemoState>(EMPTY_STATE);
    await ingestFiles(store, [ply('a.ply')]);
    const summary = await ingestFiles(store, [ply('A.PLY'), ply('b.ply')]);
    expect(summary.added).toBe(1);
    expect(summary.duplicates).toEqual(['A.PLY']);
  });

  it('resumes from an export dropped before its source files', async () => {
    const first = createStore<DemoState>(EMPTY_STATE);
    await ingestFiles(first, [ply('a.ply')]);
    const cls = createClass(first, {
      name: 'car',
      color: '#ff0000',
      geometryType: 'cuboid',
      hotkey: '1',
    });
    if (typeof cls === 'string') throw new Error(cls);
    const sample = first.getState().samples[0];
    replaceAnnotations(first, sample.id, [
      {classId: cls.id, geometryType: 'cuboid', geometry: CUBOID},
    ]);
    replaceDimensions(first, sample.id, [
      {
        kind: 'axis',
        geometry: {
          points: [
            [0, 0, 0],
            [2, 0, 0],
          ],
          plane: 'xy',
          offset: 0.2,
          axis: 'x',
        },
      },
    ]);
    const exported = JSON.stringify(buildCvp(first.getState()));

    const second = createStore<DemoState>(EMPTY_STATE);
    const resumed = await ingestFiles(second, [
      new File([exported], 'cvp.json'),
      ply('a.ply'),
    ]);
    expect(resumed.cvp).toMatchObject({
      samples: 1,
      annotations: 1,
      extras: 1,
      classes: 1,
    });
    const state = second.getState();
    const id = state.samples[0].id;
    expect(state.classes[0]).toMatchObject({
      name: 'car',
      color: '#ff0000',
      geometry_type: 'cuboid',
      hotkey: '1',
    });
    expect(state.annotations[id]).toEqual([
      expect.objectContaining({
        class_id: state.classes[0].id,
        geometry_type: 'cuboid',
        geometry: CUBOID,
      }),
    ]);
    expect(state.dimensions[id]).toEqual([
      expect.objectContaining({kind: 'axis', sample_id: id}),
    ]);
    expect(state.guides[id]).toEqual([]);
  });

  it('reports a JSON file that is not a CVP manifest', async () => {
    const store = createStore<DemoState>(EMPTY_STATE);
    const summary = await ingestFiles(store, [
      new File(['{"a":1}'], 'other.json'),
      new File(['{'], 'broken.json'),
    ]);
    expect(summary.skipped).toEqual([
      {file: 'other.json', reason: 'notCvp'},
      {file: 'broken.json', reason: 'notCvp'},
    ]);
  });
});
