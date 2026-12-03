import {describe, expect, it} from 'vitest';

import {computeVisibilityMask, isEverythingVisible} from '@/lib/point-cloud-visibility';

describe('computeVisibilityMask', () => {
  const labels = Uint16Array.from([0, 1, 2, 0, 2]);

  it('shows everything in all mode with no hidden classes', () => {
    const mask = computeVisibilityMask(labels, 'all', new Set());
    expect(Array.from(mask)).toEqual([1, 1, 1, 1, 1]);
  });

  it('hides labeled points in hide-labeled mode', () => {
    const mask = computeVisibilityMask(labels, 'hide-labeled', new Set());
    expect(Array.from(mask)).toEqual([1, 0, 0, 1, 0]);
  });

  it('hides unlabeled points in labeled-only mode', () => {
    const mask = computeVisibilityMask(labels, 'labeled-only', new Set());
    expect(Array.from(mask)).toEqual([0, 1, 1, 0, 1]);
  });

  it('hides individually hidden classes in all mode', () => {
    const mask = computeVisibilityMask(labels, 'all', new Set([2]));
    expect(Array.from(mask)).toEqual([1, 1, 0, 1, 0]);
  });

  it('combines labeled-only with per-class hiding', () => {
    const mask = computeVisibilityMask(labels, 'labeled-only', new Set([1]));
    expect(Array.from(mask)).toEqual([0, 0, 1, 0, 1]);
  });

  it('reuses the out buffer when its length matches', () => {
    const out = new Uint8Array(labels.length);
    const mask = computeVisibilityMask(labels, 'all', new Set(), out);
    expect(mask).toBe(out);
    const fresh = computeVisibilityMask(labels, 'all', new Set(), new Uint8Array(2));
    expect(fresh).toHaveLength(labels.length);
  });
});

describe('isEverythingVisible', () => {
  it('is true only for all mode without hidden classes', () => {
    expect(isEverythingVisible('all', new Set())).toBe(true);
    expect(isEverythingVisible('all', new Set([1]))).toBe(false);
    expect(isEverythingVisible('hide-labeled', new Set())).toBe(false);
    expect(isEverythingVisible('labeled-only', new Set())).toBe(false);
  });
});
