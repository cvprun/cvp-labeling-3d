import {describe, expect, it} from 'vitest';

import {
  interpolateCuboid,
  interpolateGeometry,
  interpolateKeypoints3D,
  interpolatePoint3D,
  interpolatePolygon3D,
  interpolatePolyline3D,
  locate,
} from '@/lib/interpolation';
import type {CuboidGeometry, Keypoints3DGeometry} from '@/types/dataset';

const box = (
  x: number,
  yaw = 0,
  size: [number, number, number] = [4, 2, 1.6]
): CuboidGeometry => ({position: [x, 0, 0], dimensions: size, rotation: [0, yaw, 0]});

describe('locate', () => {
  const keys = [
    {frame: 10, geometry: 'b'},
    {frame: 0, geometry: 'a'},
  ];

  it('finds an exact keyframe even when the keyframes are not sorted', () => {
    expect(locate(10, keys)).toEqual({kind: 'exact', geometry: 'b'});
    expect(locate(0, keys)).toEqual({kind: 'exact', geometry: 'a'});
  });

  it('finds the blend factor between two keyframes', () => {
    expect(locate(4, keys)).toEqual({kind: 'between', prev: 'a', next: 'b', t: 0.4});
  });

  it('returns null outside the range, with one non-matching keyframe or none', () => {
    expect(locate(-1, keys)).toBeNull();
    expect(locate(11, keys)).toBeNull();
    expect(locate(3, [{frame: 5, geometry: 'a'}])).toBeNull();
    expect(locate(5, [{frame: 5, geometry: 'a'}])).toEqual({
      kind: 'exact',
      geometry: 'a',
    });
    expect(locate(0, [])).toBeNull();
  });
});

describe('interpolateCuboid', () => {
  it('returns the keyframe itself on an exact frame', () => {
    const a = box(0);
    expect(
      interpolateCuboid(0, [
        {frame: 0, geometry: a},
        {frame: 10, geometry: box(10)},
      ])
    ).toBe(a);
  });

  it('blends position and size linearly and turns the yaw', () => {
    const result = interpolateCuboid(5, [
      {frame: 0, geometry: box(0, 0, [4, 2, 1])},
      {frame: 10, geometry: box(10, 1, [6, 2, 2])},
    ]);
    expect(result?.position).toEqual([5, 0, 0]);
    expect(result?.dimensions).toEqual([5, 2, 1.5]);
    expect(result?.rotation[0]).toBe(0);
    expect(result?.rotation[1]).toBeCloseTo(0.5, 9);
    expect(result?.rotation[2]).toBe(0);
  });

  it('returns null outside the keyframes', () => {
    const keys = [
      {frame: 2, geometry: box(0)},
      {frame: 4, geometry: box(1)},
    ];
    expect(interpolateCuboid(1, keys)).toBeNull();
    expect(interpolateCuboid(5, keys)).toBeNull();
  });
});

describe('interpolatePoint3D', () => {
  it('blends x, y and z', () => {
    expect(
      interpolatePoint3D(1, [
        {frame: 0, geometry: {x: 0, y: 0, z: 0}},
        {frame: 4, geometry: {x: 4, y: 8, z: -4}},
      ])
    ).toEqual({x: 1, y: 2, z: -1});
  });
});

describe('interpolatePolyline3D / interpolatePolygon3D', () => {
  it('blends each vertex', () => {
    expect(
      interpolatePolyline3D(1, [
        {
          frame: 0,
          geometry: {
            points: [
              [0, 0, 0],
              [2, 0, 0],
            ],
          },
        },
        {
          frame: 2,
          geometry: {
            points: [
              [0, 2, 0],
              [2, 2, 2],
            ],
          },
        },
      ])
    ).toEqual({
      points: [
        [0, 1, 0],
        [2, 1, 1],
      ],
    });
    expect(
      interpolatePolygon3D(1, [
        {
          frame: 0,
          geometry: {
            exterior: [
              [0, 0, 0],
              [2, 0, 0],
              [2, 0, 2],
            ],
          },
        },
        {
          frame: 2,
          geometry: {
            exterior: [
              [2, 0, 0],
              [4, 0, 0],
              [4, 0, 2],
            ],
          },
        },
      ])
    ).toEqual({
      exterior: [
        [1, 0, 0],
        [3, 0, 0],
        [3, 0, 2],
      ],
    });
  });

  it('returns null when the vertex counts differ', () => {
    expect(
      interpolatePolyline3D(1, [
        {
          frame: 0,
          geometry: {
            points: [
              [0, 0, 0],
              [2, 0, 0],
            ],
          },
        },
        {frame: 2, geometry: {points: [[0, 2, 0]]}},
      ])
    ).toBeNull();
    expect(
      interpolatePolygon3D(1, [
        {
          frame: 0,
          geometry: {
            exterior: [
              [0, 0, 0],
              [2, 0, 0],
              [2, 0, 2],
            ],
          },
        },
        {
          frame: 2,
          geometry: {
            exterior: [
              [0, 0, 0],
              [2, 0, 0],
              [2, 0, 2],
              [0, 0, 2],
            ],
          },
        },
      ])
    ).toBeNull();
  });
});

describe('interpolateKeypoints3D', () => {
  const pose = (dx: number, visibility: 0 | 1 | 2): Keypoints3DGeometry => ({
    nodes: [
      {name: 'head', x: dx, y: 2, z: 0, visibility},
      {name: 'hip', x: dx, y: 1, z: 0, visibility: 2},
    ],
    edges: [[0, 1]],
  });

  it('blends the joints and keeps the previous keyframe for the rest', () => {
    expect(
      interpolateKeypoints3D(1, [
        {frame: 0, geometry: pose(0, 1)},
        {frame: 2, geometry: pose(2, 2)},
      ])
    ).toEqual({
      nodes: [
        {name: 'head', x: 1, y: 2, z: 0, visibility: 1},
        {name: 'hip', x: 1, y: 1, z: 0, visibility: 2},
      ],
      edges: [[0, 1]],
    });
  });

  it('returns null when the joint counts differ', () => {
    const short = {nodes: [{x: 0, y: 0, z: 0, visibility: 2 as const}]};
    expect(
      interpolateKeypoints3D(1, [
        {frame: 0, geometry: pose(0, 2)},
        {frame: 2, geometry: short},
      ])
    ).toBeNull();
  });
});

describe('interpolateGeometry', () => {
  it('dispatches by geometry type', () => {
    expect(
      interpolateGeometry('point_3d', 1, [
        {frame: 0, geometry: {x: 0, y: 0, z: 0}},
        {frame: 2, geometry: {x: 2, y: 0, z: 0}},
      ])
    ).toEqual({x: 1, y: 0, z: 0});
    expect(
      interpolateGeometry('cuboid', 1, [
        {frame: 0, geometry: box(0)},
        {frame: 2, geometry: box(2)},
      ])
    ).toMatchObject({position: [1, 0, 0]});
  });

  it('does not interpolate point segmentation or classification', () => {
    const keys = [
      {frame: 0, geometry: {rle: 'AQ', count: 1}},
      {frame: 2, geometry: {rle: 'AQ', count: 1}},
    ];
    expect(interpolateGeometry('point_segmentation', 1, keys)).toBeNull();
    expect(
      interpolateGeometry('classification', 1, [
        {frame: 0, geometry: {}},
        {frame: 2, geometry: {}},
      ])
    ).toBeNull();
  });
});
