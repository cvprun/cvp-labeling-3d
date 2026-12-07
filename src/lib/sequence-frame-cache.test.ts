import {describe, expect, it, vi} from 'vitest';

import {createFrameCache} from '@/lib/sequence-frame-cache';

/** 부른 순서와 신호를 기록하고, 시험이 정한 때 끝내는 읽기. */
function loader() {
  const calls: Array<{
    index: number;
    signal: AbortSignal;
    resolve: (v: number) => void;
    reject: (e: unknown) => void;
  }> = [];
  const load = vi.fn(
    (index: number, signal: AbortSignal) =>
      new Promise<number>((resolve, reject) =>
        calls.push({index, signal, resolve, reject})
      )
  );
  const finish = async (index: number, value = 100) => {
    const call = calls.find(c => c.index === index && !c.signal.aborted);
    if (!call) throw new Error(`no pending load for ${index}`);
    calls.splice(calls.indexOf(call), 1);
    call.resolve(value);
    await Promise.resolve();
    await Promise.resolve();
  };
  const fail = async (index: number) => {
    const call = calls.find(c => c.index === index);
    if (!call) throw new Error(`no pending load for ${index}`);
    calls.splice(calls.indexOf(call), 1);
    call.reject(new Error('offline'));
    await Promise.resolve();
    await Promise.resolve();
  };
  return {calls, load, finish, fail};
}

describe('createFrameCache', () => {
  it('loads the current frame first, then ahead, then behind', async () => {
    const l = loader();
    const cache = createFrameCache({
      frameCount: 10,
      load: l.load,
      size: v => v,
      prefetch: 2,
      concurrency: 1,
    });
    cache.focus(4);
    const order = [];
    while (l.calls.length > 0) {
      const next = l.calls[0].index;
      order.push(next);
      await l.finish(next);
    }
    expect(order).toEqual([4, 5, 6, 3, 2]);
    expect(cache.readyFrames()).toEqual([2, 3, 4, 5, 6]);
    expect(cache.get(5)).toBe(100);
  });

  it('keeps the window inside the sequence', async () => {
    const l = loader();
    const cache = createFrameCache({
      frameCount: 3,
      load: l.load,
      size: v => v,
      prefetch: 4,
    });
    cache.focus(0);
    for (const i of [0, 1, 2]) await l.finish(i);
    expect(l.load.mock.calls.map(c => c[0])).toEqual([0, 1, 2]);
    expect(cache.readyFrames()).toEqual([0, 1, 2]);
  });

  it('drops the frames farthest from the current one past the frame limit', async () => {
    const l = loader();
    const cache = createFrameCache({
      frameCount: 20,
      load: l.load,
      size: () => 1,
      prefetch: 1,
      maxFrames: 3,
      concurrency: 3,
    });
    cache.focus(1);
    for (const i of [1, 2, 0]) await l.finish(i);
    cache.focus(3);
    for (const i of [3, 4]) await l.finish(i);
    // 0 · 1 · 2 · 3 · 4 가운데 3 에서 먼 0 과 1 이 빠진다.
    expect(cache.readyFrames()).toEqual([2, 3, 4]);
  });

  it('drops frames past the point limit but never the current one', async () => {
    const l = loader();
    const cache = createFrameCache({
      frameCount: 5,
      load: l.load,
      size: v => v,
      prefetch: 1,
      maxPoints: 150,
      concurrency: 3,
    });
    cache.focus(2);
    await l.finish(2, 200);
    expect(cache.readyFrames()).toEqual([2]);
    await l.finish(3, 10);
    expect(cache.readyFrames()).toEqual([2]);
  });

  it('cancels loads that fall out of the window when the frame jumps', async () => {
    const l = loader();
    const cache = createFrameCache({
      frameCount: 100,
      load: l.load,
      size: v => v,
      prefetch: 1,
      concurrency: 3,
    });
    cache.focus(0);
    const first = l.calls.map(c => c.signal);
    cache.focus(50);
    expect(first.every(s => s.aborted)).toBe(true);
    expect(cache.status(0)).toBe('idle');
    expect(l.calls.filter(c => !c.signal.aborted).map(c => c.index)).toEqual([
      50, 51, 49,
    ]);
  });

  it('waits for retry after a failure and notifies listeners', async () => {
    const l = loader();
    const cache = createFrameCache({
      frameCount: 2,
      load: l.load,
      size: v => v,
      prefetch: 0,
    });
    const listener = vi.fn();
    cache.subscribe(listener);
    cache.focus(0);
    await l.fail(0);
    expect(cache.status(0)).toBe('error');
    expect(cache.error(0)).toBeInstanceOf(Error);
    cache.focus(0);
    expect(l.load).toHaveBeenCalledTimes(1);
    cache.retry(0);
    expect(cache.status(0)).toBe('loading');
    await l.finish(0);
    expect(cache.status(0)).toBe('ready');
    expect(listener).toHaveBeenCalled();
  });

  it('forgets everything and ignores late results once disposed', async () => {
    const l = loader();
    const cache = createFrameCache({
      frameCount: 2,
      load: l.load,
      size: v => v,
      prefetch: 1,
    });
    const listener = vi.fn();
    cache.subscribe(listener);
    cache.focus(0);
    listener.mockClear();
    const signals = l.calls.map(c => c.signal);
    cache.dispose();
    expect(signals.every(s => s.aborted)).toBe(true);
    l.calls[0].resolve(1);
    await Promise.resolve();
    expect(cache.readyFrames()).toEqual([]);
    expect(listener).not.toHaveBeenCalled();
    // 비운 뒤에도 다시 쓸 수 있다.
    cache.focus(1);
    await l.finish(1, 7);
    expect(cache.get(1)).toBe(7);
    expect(cache.version()).toBeGreaterThan(0);
  });
});
