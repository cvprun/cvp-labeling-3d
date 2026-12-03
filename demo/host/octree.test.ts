import {beforeEach, describe, expect, it, vi} from 'vitest';

import {buildOctree} from '~/host/octree';

const build = vi.hoisted(() => ({
  run: vi.fn(),
  terminate: vi.fn(),
}));

vi.mock('@cvprun/labeling-3d/pointcloud', () => ({
  buildCvpoOffThread: build.run,
  terminateCvpoWorker: build.terminate,
}));

type Progress = (stage: 'read' | 'build' | 'encode', fraction: number) => void;

const OUTPUT = {
  parts: [new Uint8Array([1, 2, 3])],
  header: {pointCount: 2407, halfSize: 5},
  nodeCount: 3,
};

describe('buildOctree', () => {
  beforeEach(() => {
    build.run.mockReset();
    build.terminate.mockReset();
  });

  it('returns the octree and its metadata and ignores progress after the result', async () => {
    let late: (() => void) | undefined;
    build.run.mockImplementation(
      (_file: Blob, _name: string, _options: object, progress: Progress) => {
        progress('build', 0.5);
        late = () => progress('encode', 1);
        return Promise.resolve(OUTPUT);
      }
    );
    const onProgress = vi.fn();
    const built = await buildOctree(new Blob(['ply']), 'a.ply', onProgress);
    expect(built.info).toEqual({pointCount: 2407, nodeCount: 3, span: 10});
    expect(built.blob.size).toBe(3);
    late?.();
    expect(onProgress.mock.calls).toEqual([
      ['build', 0.5],
      ['upload', 1],
    ]);
  });

  it('stops the worker when canceled', async () => {
    build.run.mockReturnValue(new Promise(() => {}));
    const controller = new AbortController();
    const pending = buildOctree(
      new Blob(['ply']),
      'a.ply',
      undefined,
      controller.signal
    );
    controller.abort();
    await expect(pending).rejects.toMatchObject({name: 'AbortError'});
    expect(build.terminate).toHaveBeenCalledTimes(1);
  });
});
