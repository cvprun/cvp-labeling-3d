import {describe, expect, it} from 'vitest';

import {DEFAULT_SEQUENCE_FPS, sampleSequenceMeta} from '@/lib/sample-meta';

const frames = (n: number) => Array.from({length: n}, (_, i) => ({name: `${i}.pcd`}));

describe('sampleSequenceMeta', () => {
  it('reads a sample without a frame count as a single cloud', () => {
    expect(sampleSequenceMeta({frame_count: null, metadata: {}})).toBeNull();
    expect(sampleSequenceMeta({metadata: {frames: frames(2)}})).toBeNull();
  });

  it('reads the frames and the rate of a sequence', () => {
    expect(
      sampleSequenceMeta({
        frame_count: 2,
        metadata: {fps: 5, frames: [{name: 'a.laz', timestamp: 0.5}, {name: 'b.laz'}]},
      })
    ).toEqual({
      ok: true,
      meta: {
        frameCount: 2,
        fps: 5,
        frames: [{name: 'a.laz', timestamp: 0.5}, {name: 'b.laz'}],
      },
    });
  });

  it.each([undefined, 0, -3, Number.NaN, 'fast'])(
    'falls back to %s → the default rate',
    fps => {
      const result = sampleSequenceMeta({
        frame_count: 1,
        metadata: {fps, frames: frames(1)},
      });
      expect(result).toMatchObject({ok: true, meta: {fps: DEFAULT_SEQUENCE_FPS}});
    }
  );

  it('ignores a timestamp that is not a finite number', () => {
    const result = sampleSequenceMeta({
      frame_count: 1,
      metadata: {frames: [{name: 'a.pcd', timestamp: 'soon'}]},
    });
    expect(result).toMatchObject({ok: true, meta: {frames: [{name: 'a.pcd'}]}});
  });

  it.each([
    [0, frames(0), 'frameCount'],
    [1.5, frames(1), 'frameCount'],
    [3, frames(2), 'frames'],
    [2, undefined, 'frames'],
    [2, 'a.pcd,b.pcd', 'frames'],
    [2, [{name: 'a.pcd'}, {name: '  '}], 'frameName'],
    [2, [{name: 'a.pcd'}, null], 'frameName'],
    [1, [{file: 'a.pcd'}], 'frameName'],
  ])('rejects frame_count %s with frames %j (%s)', (count, list, problem) => {
    expect(sampleSequenceMeta({frame_count: count, metadata: {frames: list}})).toEqual({
      ok: false,
      problem,
    });
  });
});
