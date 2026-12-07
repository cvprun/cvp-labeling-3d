import {describe, expect, it, vi} from 'vitest';

import type {ParsedPointCloud} from '@/lib/point-cloud-parse';
import {createOriginAligner, shiftToOrigin} from '@/lib/sequence-origin';

/** 파일 좌표 `world` 를 이동량 `origin` 만큼 빼서 읽은 프레임. */
function frame(world: number[], origin?: [number, number, number]): ParsedPointCloud {
  const positions = Float32Array.from(
    world,
    (v, i) => v - (origin ? origin[i % 3] : 0)
  );
  return {positions, colors: null, count: world.length / 3, origin};
}

describe('shiftToOrigin', () => {
  it('moves a frame into the reference origin', () => {
    const cloud = shiftToOrigin(frame([5, 6, 7], [1, 2, 3]), [4, 4, 4]);
    expect([...cloud.positions]).toEqual([1, 2, 3]);
    expect(cloud.origin).toEqual([4, 4, 4]);
  });

  it('gives file coordinates without a reference and leaves origin-less frames alone', () => {
    expect([...shiftToOrigin(frame([5, 6, 7], [1, 2, 3]), null).positions]).toEqual([
      5, 6, 7,
    ]);
    const plain = frame([5, 6, 7]);
    expect(shiftToOrigin(plain, [1, 1, 1])).toBe(plain);
    expect([...plain.positions]).toEqual([5, 6, 7]);
  });
});

describe('createOriginAligner', () => {
  it('puts every frame on the first frame origin so the same world point stays put', async () => {
    const readFirst = vi.fn(() => Promise.resolve([100, 200, 0] as const));
    const aligner = createOriginAligner(readFirst);
    const first = await aligner.align(0, frame([110, 210, 5], [100, 200, 0]));
    const later = await aligner.align(7, frame([110, 210, 5], [90, 205, 1]));
    expect([...later.positions]).toEqual([...first.positions]);
    expect([...first.positions]).toEqual([10, 10, 5]);
    expect(readFirst).not.toHaveBeenCalled();
  });

  it('reads the first frame origin once when another frame comes first', async () => {
    const readFirst = vi.fn(() => Promise.resolve([100, 200, 0] as const));
    const aligner = createOriginAligner(readFirst);
    const [a, b] = await Promise.all([
      aligner.align(3, frame([110, 210, 5], [90, 205, 1])),
      aligner.align(4, frame([111, 210, 5], [95, 201, 2])),
    ]);
    expect([...a.positions]).toEqual([10, 10, 5]);
    expect([...b.positions]).toEqual([11, 10, 5]);
    expect(readFirst).toHaveBeenCalledTimes(1);
  });

  it('asks again after a failed read', async () => {
    const readFirst = vi
      .fn<() => Promise<readonly [number, number, number] | null>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([0, 0, 0]);
    const aligner = createOriginAligner(readFirst);
    await expect(aligner.align(2, frame([1, 1, 1], [1, 0, 0]))).rejects.toThrow(
      'offline'
    );
    const cloud = await aligner.align(2, frame([1, 1, 1], [1, 0, 0]));
    expect([...cloud.positions]).toEqual([1, 1, 1]);
  });

  it('leaves frames without an origin (PLY, PCD, XYZ …) as read', async () => {
    const readFirst = vi.fn(() => Promise.resolve(null));
    const aligner = createOriginAligner(readFirst);
    const cloud = await aligner.align(5, frame([1, 2, 3]));
    expect([...cloud.positions]).toEqual([1, 2, 3]);
    expect(readFirst).not.toHaveBeenCalled();
  });
});
