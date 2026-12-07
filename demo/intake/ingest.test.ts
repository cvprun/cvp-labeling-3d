import {describe, expect, it} from 'vitest';

import {buildCvp} from '~/cvp/build';
import {createClass, replaceAnnotations, replaceDimensions} from '~/host/actions';
import {createStore, EMPTY_STATE, type DemoState} from '~/host/store';
import {folderCloudCount, ingestFiles} from '~/intake/ingest';
import {zipFile} from '~/test/make-zip';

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

  describe('sequences', () => {
    const FRAMES = [
      {name: 'seq/10.xyz', data: '10 0 0\n'},
      {name: 'seq/2.xyz', data: '2 0 0\n'},
      {name: 'seq/1.xyz', data: '1 0 0\n'},
      {name: '__MACOSX/seq/._1.xyz', data: 'junk'},
      {name: 'seq/readme.txt.bak', data: 'note'},
    ];

    it('adds a zip as one sequence with frames in natural order', async () => {
      const store = createStore<DemoState>(EMPTY_STATE);
      const summary = await ingestFiles(store, [
        zipFile('drive.zip', FRAMES, {deflate: true}),
      ]);
      expect(summary).toMatchObject({added: 1, skipped: []});
      const [sample] = store.getState().samples;
      expect(sample).toMatchObject({
        name: 'drive.zip',
        sample_type: 'point_cloud',
        frame_count: 3,
        metadata: {
          fps: 10,
          frames: [{name: 'seq/1.xyz'}, {name: 'seq/2.xyz'}, {name: 'seq/10.xyz'}],
        },
      });
      const reads = store.getState().frameSources[sample.id];
      expect(await Promise.all(reads.map(read => read().then(b => b.text())))).toEqual([
        '1 0 0\n',
        '2 0 0\n',
        '10 0 0\n',
      ]);
    });

    it('skips a Pointcept bundle, an empty zip and a broken zip', async () => {
      const store = createStore<DemoState>(EMPTY_STATE);
      const summary = await ingestFiles(store, [
        zipFile('scene.zip', [
          {name: 'scene/coord.npy', data: 'x'},
          {name: 'scene/color.npy', data: 'x'},
        ]),
        zipFile('empty.zip', [{name: 'notes.md', data: 'x'}]),
        new File(['nope'], 'broken.zip'),
        zipFile('big.zip', FRAMES, {zip64: true}),
      ]);
      expect(summary.added).toBe(0);
      expect(summary.skipped).toEqual([
        {file: 'scene.zip', reason: 'unsupported'},
        {file: 'empty.zip', reason: 'noFrames'},
        {file: 'broken.zip', reason: 'badZip'},
        {file: 'big.zip', reason: 'zip64'},
      ]);
      expect(store.getState().samples).toEqual([]);
    });

    it('adds a folder as one sequence and its other files as loose files', async () => {
      const store = createStore<DemoState>(EMPTY_STATE);
      const folder = {
        name: 'drive',
        files: [
          {path: 'lidar/10.ply', file: ply('10.ply')},
          {path: 'lidar/9.ply', file: ply('9.ply')},
          {path: 'notes.png', file: new File(['png'], 'notes.png')},
        ],
      };
      expect(folderCloudCount(folder)).toBe(2);
      const summary = await ingestFiles(store, [ply('single.ply')], {
        folders: [folder],
      });
      expect(summary.added).toBe(2);
      expect(summary.skipped).toEqual([{file: 'notes.png', reason: 'unsupported'}]);
      const samples = store.getState().samples;
      expect(samples.map(s => [s.name, s.frame_count])).toEqual([
        ['single.ply', null],
        ['drive', 2],
      ]);
      expect(samples[1].metadata).toEqual({
        fps: 10,
        frames: [{name: 'lidar/9.ply'}, {name: 'lidar/10.ply'}],
      });
      expect(store.getState().files[samples[1].id]).toBeUndefined();
      expect(await store.getState().frameSources[samples[1].id][0]()).toBe(
        folder.files[1].file
      );
    });

    it('skips a sequence whose name is taken', async () => {
      const store = createStore<DemoState>(EMPTY_STATE);
      await ingestFiles(store, [zipFile('drive.zip', FRAMES)]);
      const summary = await ingestFiles(store, [zipFile('DRIVE.zip', FRAMES)]);
      expect(summary).toMatchObject({added: 0, duplicates: ['DRIVE.zip']});
    });

    it('round-trips frame and track fields through a CVP export', async () => {
      const first = createStore<DemoState>(EMPTY_STATE);
      await ingestFiles(first, [zipFile('drive.zip', FRAMES)]);
      const cls = createClass(first, {
        name: 'car',
        color: '#ff0000',
        geometryType: 'cuboid',
        hotkey: '1',
      });
      if (typeof cls === 'string') throw new Error(cls);
      const sample = first.getState().samples[0];
      replaceAnnotations(first, sample.id, [
        {
          classId: cls.id,
          geometryType: 'cuboid',
          geometry: CUBOID,
          frameIndex: 0,
          trackId: 'trk-1',
        },
        {
          classId: cls.id,
          geometryType: 'cuboid',
          geometry: CUBOID,
          frameIndex: 2,
          trackId: 'trk-1',
        },
      ]);
      const exported = JSON.stringify(buildCvp(first.getState()));

      const second = createStore<DemoState>(EMPTY_STATE);
      await ingestFiles(second, [
        new File([exported], 'cvp.json'),
        zipFile('drive.zip', FRAMES),
      ]);
      const state = second.getState();
      expect(
        state.annotations[state.samples[0].id].map(a => [a.frame_index, a.track_id])
      ).toEqual([
        [0, 'trk-1'],
        [2, 'trk-1'],
      ]);
    });
  });
});
