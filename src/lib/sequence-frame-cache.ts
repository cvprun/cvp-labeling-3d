/**
 * 시퀀스의 프레임 캐시. 읽어서 푼 프레임을 보관하고, 지금 프레임의 앞뒤를 미리 읽는다. 시퀀스 샘플을 열 때 하나 만들고
 * 샘플을 떠나면 비운다(`dispose`). 비운 뒤에도 `focus` 하면 다시 읽는다(StrictMode 의 마운트 되풀이). 단일
 * 클라우드에서는 만들지 않는다.
 *
 * - 미리 읽는 순서: 지금 프레임, 뒤로 1 … `prefetch`, 앞으로 1 … `prefetch`(재생은 뒤로 간다)
 * - 한도: 보관한 프레임 수가 `maxFrames` 를 넘거나 점 합이 `maxPoints` 를 넘으면 지금 프레임에서 먼 것부터 버린다
 * - 지금 프레임을 옮겨 창 밖으로 나간 읽기는 취소한다(건너뛴 프레임을 끝까지 받지 않는다)
 * - 실패한 프레임은 다시 읽지 않고 `retry` 를 기다린다
 */

export type FrameStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface FrameCacheOptions<T> {
  frameCount: number;
  /** 프레임 하나를 읽고 푼다. `signal` 이 끊기면 그만둔다. */
  load: (index: number, signal: AbortSignal) => Promise<T>;
  /** 보관 한도에 셀 크기(점 수). */
  size: (value: T) => number;
  /** 지금 프레임의 앞뒤로 미리 읽을 프레임 수. */
  prefetch?: number;
  maxFrames?: number;
  maxPoints?: number;
  /** 한 번에 읽는 프레임 수. */
  concurrency?: number;
}

export interface FrameCache<T> {
  get(index: number): T | undefined;
  status(index: number): FrameStatus;
  error(index: number): unknown;
  /** 지금 프레임을 옮긴다. 창 밖의 읽기를 취소하고 창 안을 미리 읽는다. */
  focus(index: number): void;
  /** 실패한 프레임을 다시 읽는다. */
  retry(index: number): void;
  /** 보관한 프레임(오름차순). */
  readyFrames(): number[];
  /** 상태가 바뀔 때마다 부른다. 해제 함수를 준다. */
  subscribe(listener: () => void): () => void;
  /** 상태가 바뀔 때마다 오르는 값(`useSyncExternalStore` 의 스냅숏). */
  version(): number;
  /** 읽는 중인 것을 모두 취소하고 비운다. 늦게 끝난 읽기는 버린다. */
  dispose(): void;
}

export const FRAME_CACHE_DEFAULTS = {
  prefetch: 8,
  maxFrames: 64,
  maxPoints: 8_000_000,
  concurrency: 2,
} as const;

interface Entry<T> {
  status: FrameStatus;
  value?: T;
  size: number;
  error?: unknown;
  controller?: AbortController;
}

export function createFrameCache<T>(options: FrameCacheOptions<T>): FrameCache<T> {
  const {frameCount, load, size} = options;
  const prefetch = options.prefetch ?? FRAME_CACHE_DEFAULTS.prefetch;
  const maxFrames = options.maxFrames ?? FRAME_CACHE_DEFAULTS.maxFrames;
  const maxPoints = options.maxPoints ?? FRAME_CACHE_DEFAULTS.maxPoints;
  const concurrency = options.concurrency ?? FRAME_CACHE_DEFAULTS.concurrency;
  const entries = new Map<number, Entry<T>>();
  const listeners = new Set<() => void>();
  let current = 0;
  // dispose 마다 오른다. 그 앞에 시작한 읽기의 결과는 버린다.
  let generation = 0;
  let revision = 0;

  const notify = () => {
    revision++;
    for (const listener of [...listeners]) listener();
  };

  /** 미리 읽을 프레임(우선순위 순). */
  const wanted = (): number[] => {
    const order = [current];
    for (let d = 1; d <= prefetch; d++) order.push(current + d);
    for (let d = 1; d <= prefetch; d++) order.push(current - d);
    return order.filter(i => i >= 0 && i < frameCount);
  };

  const loadingCount = () => {
    let n = 0;
    for (const entry of entries.values()) if (entry.status === 'loading') n++;
    return n;
  };

  const evict = () => {
    const ready = [...entries.entries()].filter(([, e]) => e.status === 'ready');
    let points = ready.reduce((sum, [, e]) => sum + e.size, 0);
    let frames = ready.length;
    // 먼 것부터, 거리가 같으면 지나온 쪽(앞)부터 버린다.
    ready.sort(([a], [b]) => Math.abs(b - current) - Math.abs(a - current) || a - b);
    for (const [index, entry] of ready) {
      if (frames <= maxFrames && points <= maxPoints) break;
      if (index === current) continue;
      entries.delete(index);
      frames--;
      points -= entry.size;
    }
  };

  const start = (index: number) => {
    const controller = new AbortController();
    const entry: Entry<T> = {status: 'loading', size: 0, controller};
    const startedIn = generation;
    entries.set(index, entry);
    const stale = () => startedIn !== generation || entries.get(index) !== entry;
    load(index, controller.signal).then(
      value => {
        if (stale()) return;
        entry.status = 'ready';
        entry.value = value;
        entry.size = size(value);
        entry.controller = undefined;
        evict();
        pump();
        notify();
      },
      (error: unknown) => {
        if (stale()) return;
        entry.status = 'error';
        entry.error = error;
        entry.controller = undefined;
        pump();
        notify();
      }
    );
  };

  function pump() {
    for (const index of wanted()) {
      if (loadingCount() >= concurrency) return;
      if (!entries.has(index)) start(index);
    }
  }

  return {
    get: index => entries.get(index)?.value,
    status: index => entries.get(index)?.status ?? 'idle',
    error: index => entries.get(index)?.error,
    focus: index => {
      current = Math.max(0, Math.min(frameCount - 1, Math.round(index)));
      const keep = new Set(wanted());
      for (const [i, entry] of entries) {
        if (entry.status === 'loading' && !keep.has(i)) {
          entry.controller?.abort();
          entries.delete(i);
        }
      }
      // 지금 프레임은 한도와 상관없이 바로 읽는다.
      if (!entries.has(current)) start(current);
      pump();
      notify();
    },
    retry: index => {
      if (entries.get(index)?.status !== 'error') return;
      entries.delete(index);
      start(index);
      notify();
    },
    readyFrames: () =>
      [...entries.entries()]
        .filter(([, e]) => e.status === 'ready')
        .map(([i]) => i)
        .sort((a, b) => a - b),
    subscribe: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    version: () => revision,
    dispose: () => {
      generation++;
      for (const entry of entries.values()) entry.controller?.abort();
      entries.clear();
    },
  };
}
