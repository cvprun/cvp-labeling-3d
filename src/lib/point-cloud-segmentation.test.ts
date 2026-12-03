import {describe, expect, it} from 'vitest';

import {
  createSegHistory,
  hexToRgbFloat,
  isNearSurfaceDepth,
  maskToRle,
  pointInPolygon,
  pushSegPatch,
  redoSegPatch,
  rleToMask,
  SEG_HISTORY_LIMIT,
  type SegPatch,
  undoSegPatch,
} from '@/lib/point-cloud-segmentation';

describe('point segmentation RLE', () => {
  const roundtrip = (mask: number[]) => {
    const u8 = Uint8Array.from(mask);
    return Array.from(rleToMask(maskToRle(u8), u8.length));
  };

  it('round-trips simple masks', () => {
    expect(roundtrip([0, 0, 0, 1, 1, 1, 0])).toEqual([0, 0, 0, 1, 1, 1, 0]);
    expect(roundtrip([1, 1, 0, 0, 1])).toEqual([1, 1, 0, 0, 1]);
    expect(roundtrip([0, 0, 0, 0])).toEqual([0, 0, 0, 0]);
    expect(roundtrip([1, 1, 1, 1])).toEqual([1, 1, 1, 1]);
    expect(roundtrip([1])).toEqual([1]);
    expect(roundtrip([0])).toEqual([0]);
  });

  it('round-trips a large strided mask', () => {
    const n = 50_000;
    const mask = new Uint8Array(n);
    for (let i = 0; i < n; i++) mask[i] = i % 7 === 0 ? 1 : 0;
    expect(rleToMask(maskToRle(mask), n)).toEqual(mask);
  });

  it('decodes an empty string to an all-zero mask', () => {
    expect(Array.from(rleToMask('', 3))).toEqual([0, 0, 0]);
  });
});

describe('pointInPolygon', () => {
  const square: ReadonlyArray<readonly number[]> = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ];

  it('returns true for a point inside', () => {
    expect(pointInPolygon(5, 5, square)).toBe(true);
  });

  it('returns false for a point outside', () => {
    expect(pointInPolygon(20, 5, square)).toBe(false);
    expect(pointInPolygon(-1, -1, square)).toBe(false);
  });

  it('handles concave (lasso-like) polygons', () => {
    // Arrow/notched shape: the notch carves out the middle-right area.
    const concave: ReadonlyArray<readonly number[]> = [
      [0, 0],
      [10, 0],
      [10, 10],
      [5, 5],
      [0, 10],
    ];
    expect(pointInPolygon(2, 1, concave)).toBe(true);
    expect(pointInPolygon(5, 9, concave)).toBe(false); // inside the notch
  });
});

describe('isNearSurfaceDepth', () => {
  it('accepts the frontmost point itself (depth equals surface)', () => {
    expect(isNearSurfaceDepth(10, 10, 50)).toBe(true);
  });

  it('accepts points just behind the visible surface', () => {
    // 1% relative tolerance at depth 10 → up to ~0.1 behind; scene floor
    // 0.002 * 50 = 0.1 as well.
    expect(isNearSurfaceDepth(10.05, 10, 50)).toBe(true);
  });

  it('rejects points clearly occluded by the surface', () => {
    expect(isNearSurfaceDepth(15, 10, 50)).toBe(false);
  });

  it('accepts anything when the pixel has no rendered surface', () => {
    expect(isNearSurfaceDepth(123, Infinity, 50)).toBe(true);
  });

  it('keeps a scene-scale tolerance when surface depth is near zero', () => {
    // Relative term vanishes at depth 0; the 0.002 * radius floor remains.
    expect(isNearSurfaceDepth(0.05, 0, 100)).toBe(true);
    expect(isNearSurfaceDepth(0.5, 0, 100)).toBe(false);
  });
});

describe('segmentation gesture history', () => {
  const patch = (indices: number[], prev: number[], next: number[]): SegPatch => ({
    indices: Uint32Array.from(indices),
    prev: Uint16Array.from(prev),
    next: Uint16Array.from(next),
  });

  it('undoes and redoes a paint gesture', () => {
    const labels = Uint16Array.from([0, 0, 2, 0]);
    const history = createSegHistory();
    // Paint points 1 and 2 with class value 5.
    labels[1] = 5;
    labels[2] = 5;
    pushSegPatch(history, patch([1, 2], [0, 2], [5, 5]));

    expect(undoSegPatch(history, labels)).toEqual(Uint32Array.from([1, 2]));
    expect(Array.from(labels)).toEqual([0, 0, 2, 0]);

    expect(redoSegPatch(history, labels)).toEqual(Uint32Array.from([1, 2]));
    expect(Array.from(labels)).toEqual([0, 5, 5, 0]);
  });

  it('returns null when there is nothing to undo or redo', () => {
    const labels = new Uint16Array(3);
    const history = createSegHistory();
    expect(undoSegPatch(history, labels)).toBeNull();
    expect(redoSegPatch(history, labels)).toBeNull();
  });

  it('unwinds multiple gestures in reverse order', () => {
    const labels = new Uint16Array(2);
    const history = createSegHistory();
    labels[0] = 1;
    pushSegPatch(history, patch([0], [0], [1]));
    labels[0] = 2;
    pushSegPatch(history, patch([0], [1], [2]));

    undoSegPatch(history, labels);
    expect(labels[0]).toBe(1);
    undoSegPatch(history, labels);
    expect(labels[0]).toBe(0);
  });

  it('clears the redo branch on a new gesture', () => {
    const labels = new Uint16Array(1);
    const history = createSegHistory();
    labels[0] = 1;
    pushSegPatch(history, patch([0], [0], [1]));
    undoSegPatch(history, labels);
    labels[0] = 3;
    pushSegPatch(history, patch([0], [0], [3]));
    expect(redoSegPatch(history, labels)).toBeNull();
    expect(labels[0]).toBe(3);
  });

  it('ignores empty patches', () => {
    const history = createSegHistory();
    pushSegPatch(history, patch([], [], []));
    expect(history.undo).toHaveLength(0);
  });

  it('undoes and redoes instance ids alongside labels', () => {
    const labels = Uint16Array.from([0, 0]);
    const instances = Uint16Array.from([0, 0]);
    const history = createSegHistory();
    labels[0] = 1;
    labels[1] = 1;
    instances[0] = 3;
    instances[1] = 3;
    pushSegPatch(history, {
      indices: Uint32Array.from([0, 1]),
      prev: Uint16Array.from([0, 0]),
      next: Uint16Array.from([1, 1]),
      prevInstance: Uint16Array.from([0, 0]),
      nextInstance: Uint16Array.from([3, 3]),
    });
    undoSegPatch(history, labels, instances);
    expect(Array.from(labels)).toEqual([0, 0]);
    expect(Array.from(instances)).toEqual([0, 0]);
    redoSegPatch(history, labels, instances);
    expect(Array.from(labels)).toEqual([1, 1]);
    expect(Array.from(instances)).toEqual([3, 3]);
  });

  it('drops the oldest gesture beyond the history limit', () => {
    const labels = new Uint16Array(1);
    const history = createSegHistory();
    for (let v = 1; v <= SEG_HISTORY_LIMIT + 10; v++) {
      pushSegPatch(history, patch([0], [v - 1], [v]));
    }
    expect(history.undo).toHaveLength(SEG_HISTORY_LIMIT);
    // The oldest surviving patch starts at value 10, not 0.
    expect(history.undo[0].prev[0]).toBe(10);
    let steps = 0;
    while (undoSegPatch(history, labels)) steps++;
    expect(steps).toBe(SEG_HISTORY_LIMIT);
  });
});

describe('hexToRgbFloat', () => {
  it('parses #RRGGBB into normalized floats', () => {
    expect(hexToRgbFloat('#ff0000')).toEqual([1, 0, 0]);
    expect(hexToRgbFloat('#00ff00')).toEqual([0, 1, 0]);
    expect(hexToRgbFloat('#0000ff')).toEqual([0, 0, 1]);
  });

  it('expands shorthand #RGB', () => {
    expect(hexToRgbFloat('#fff')).toEqual([1, 1, 1]);
    expect(hexToRgbFloat('000')).toEqual([0, 0, 0]);
  });

  it('falls back to gray for invalid input', () => {
    expect(hexToRgbFloat('#zzz')).toEqual([0.5, 0.5, 0.5]);
  });
});
