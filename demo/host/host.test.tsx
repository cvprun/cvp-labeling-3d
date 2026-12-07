import type {ReactNode} from 'react';

import {act, renderHook} from '@testing-library/react';
import {describe, expect, it} from 'vitest';

import {EditorHostProvider, type Editor3DHost} from '@cvprun/labeling-3d';

import {
  addPointClouds,
  addSequences,
  replaceAnnotations,
  setOctree,
} from '~/host/actions';
import {createDemoHost} from '~/host/host';
import {createStore, EMPTY_STATE, type DemoState} from '~/host/store';

function setup() {
  const store = createStore<DemoState>(EMPTY_STATE);
  addPointClouds(store, [new File(['ply'], 'a.ply')]);
  const host = createDemoHost(store);
  const wrapper = ({children}: {children: ReactNode}) => (
    <EditorHostProvider host={host}>{children}</EditorHostProvider>
  );
  return {store, host, wrapper, sampleId: store.getState().samples[0].id};
}

describe('demo host', () => {
  it('gives only the sequence bundle', () => {
    const {host} = setup();
    expect(host.issues).toBeUndefined();
    expect(host.tags).toBeUndefined();
    expect(host.sampleStatus).toBeUndefined();
    expect(host.thumbnail).toBeUndefined();
    expect(host.sequence).toBeDefined();
  });

  it('reads sequence frames and rejects a missing one', async () => {
    const store = createStore<DemoState>(EMPTY_STATE);
    const frame = new Blob(['0 0 0']);
    addSequences(store, [
      {
        name: 'drive',
        mimeType: 'application/octet-stream',
        fileSize: 5,
        frames: [{name: '0.xyz', read: () => Promise.resolve(frame)}],
      },
    ]);
    const host = createDemoHost(store);
    const id = store.getState().samples[0].id;
    await expect(host.sequence?.getSampleFrameContent('local', id, 0)).resolves.toBe(
      frame
    );
    await expect(host.sequence?.getSampleFrameContent('local', id, 1)).rejects.toThrow(
      /프레임 1/
    );
  });

  it('has no thumbnails and gives the octree blob address', () => {
    const {store, host, sampleId} = setup();
    expect(host.useSampleThumbnailUrl(store.getState().samples[0], 256)).toBeNull();
    expect(host.octreeUrl('local', sampleId)).toBe('');
    Object.assign(URL, {createObjectURL: () => 'blob:octree'});
    setOctree(store, sampleId, new Blob(['cvpo']), {
      pointCount: 1,
      nodeCount: 1,
      span: 1,
    });
    expect(host.octreeUrl('local', sampleId)).toBe('blob:octree');
  });

  it('saves dimensions, guides and texture through the editor hooks', async () => {
    const {store, host, wrapper, sampleId} = setup();
    const {result} = renderHook(
      () => ({
        dimensions: host.useSampleDimensions(sampleId).data,
        replaceDimensions: host.useReplaceSampleDimensions(),
        guides: host.useSampleGuides(sampleId).data,
        replaceGuides: host.useReplaceSampleGuides(),
        upload: host.useUploadSampleTexture(),
        remove: host.useDeleteSampleTexture(),
        sample: host.useSample(sampleId).data,
      }),
      {wrapper}
    );
    expect(result.current.dimensions).toEqual([]);
    await act(async () => {
      await result.current.replaceDimensions.mutateAsync({
        sampleId,
        items: [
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
          },
        ],
      });
      await result.current.replaceGuides.mutateAsync({
        sampleId,
        items: [
          {
            kind: 'segment',
            geometry: {
              points: [
                [0, 0, 0],
                [1, 1, 1],
              ],
            },
          },
        ],
      });
    });
    expect(result.current.dimensions).toHaveLength(1);
    expect(result.current.guides).toHaveLength(1);

    const png = new File(['png'], 'photo.png', {type: 'image/png'});
    await act(() =>
      result.current.upload.mutateAsync({datasetId: 'local', sampleId, file: png})
    );
    expect(result.current.sample?.metadata.texture).toMatchObject({name: 'photo.png'});
    await expect(host.getSampleTexture('local', sampleId)).resolves.toBe(png);
    await expect(
      result.current.upload.mutateAsync({datasetId: 'local', file: png})
    ).rejects.toThrow('텍스처를 붙일 샘플을 여세요.');
    await act(() => result.current.remove.mutateAsync({datasetId: 'local', sampleId}));
    expect(result.current.sample?.metadata.texture).toBeUndefined();
    await expect(host.getSampleTexture('local', sampleId)).rejects.toThrow();
    expect(store.getState().textures).toEqual({});
  });

  it('hands the dropped file to the editor', async () => {
    const {host, sampleId} = setup();
    await expect(host.getSampleContent('local', sampleId)).resolves.toBeInstanceOf(
      File
    );
    await expect(host.getSampleContent('local', 'nope')).rejects.toThrow();
  });

  it('reads saved rows back and keeps the usage object while nothing changes', async () => {
    const {store, host, wrapper, sampleId} = setup();
    const {result, rerender} = renderHook(
      () => ({
        usage: host.useClassGeometryUsage('local', 'c'),
        rows: host.useAnnotations(sampleId).data,
      }),
      {wrapper}
    );
    const first = result.current.usage;
    rerender();
    expect(result.current.usage).toBe(first);

    act(() => {
      replaceAnnotations(store, sampleId, [
        {classId: 'c', geometryType: 'point_3d', geometry: {x: 1, y: 1, z: 1}},
      ]);
    });
    expect(result.current.usage.data).toEqual({point_3d: 1});
    expect(result.current.rows).toHaveLength(1);
    await expect(host.useFetchAnnotations.call(host)(sampleId)).resolves.toHaveLength(
      1
    );
  });

  it('rejects a class name already in use with a readable error', async () => {
    const {host, wrapper} = setup();
    const {result} = renderHook(() => host.useCreateClass(), {wrapper});
    await result.current.mutateAsync({datasetId: 'local', name: 'cat'});
    await expect(
      result.current.mutateAsync({datasetId: 'local', name: 'Cat'})
    ).rejects.toThrow('같은 이름의 클래스가 있습니다.');
  });

  it('calls the mutate callbacks', () => {
    const {host, wrapper} = setup();
    const {result} = renderHook(() => host.useCreateClass(), {wrapper});
    const outcomes: string[] = [];
    const callbacks: Parameters<
      ReturnType<Editor3DHost['useCreateClass']>['mutate']
    >[1] = {
      onSuccess: row => outcomes.push(`ok:${row?.name}`),
      onError: () => outcomes.push('error'),
    };
    result.current.mutate({datasetId: 'local', name: 'dog'}, callbacks);
    result.current.mutate({datasetId: 'local', name: 'dog'}, callbacks);
    expect(outcomes).toEqual(['ok:dog', 'error']);
  });
});
