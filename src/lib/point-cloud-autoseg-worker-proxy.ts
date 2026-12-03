// Main-thread entry to the auto-segmentation worker. Positions are
// structured-cloned (not transferred) so the caller's live geometry buffer
// stays usable; the result arrays come back zero-copy. Falls back to
// in-thread execution where Workers are unavailable (tests, SSR).

import {wrap, type Remote} from 'comlink';

import {
  autoSegment,
  type AutoSegmentParams,
  type AutoSegmentResult,
} from '@/lib/point-cloud-autoseg';
import type {PointCloudAutosegWorkerApi} from '@/lib/point-cloud-autoseg-worker';

let proxy: Remote<PointCloudAutosegWorkerApi> | null = null;
let worker: Worker | null = null;

function getWorker(): Remote<PointCloudAutosegWorkerApi> {
  if (proxy) {
    return proxy;
  }
  worker = new Worker(new URL('@/lib/point-cloud-autoseg-worker.ts', import.meta.url), {
    type: 'module',
    name: 'point-cloud-autoseg',
  });
  proxy = wrap<PointCloudAutosegWorkerApi>(worker);
  return proxy;
}

/** Run auto-segmentation off the main thread (in-thread fallback). */
export async function autoSegmentOffThread(
  positions: Float32Array,
  params: AutoSegmentParams
): Promise<AutoSegmentResult> {
  if (typeof Worker === 'undefined') {
    return autoSegment(positions, params);
  }
  try {
    return await getWorker().run(positions, params);
  } catch (err) {
    // A worker bootstrap failure (CSP, bundling) shouldn't break the feature —
    // algorithm errors themselves also surface here and re-throw identically.
    terminateAutosegWorker();
    if (err instanceof Error && /worker/i.test(err.message)) {
      return autoSegment(positions, params);
    }
    throw err;
  }
}

export function terminateAutosegWorker() {
  if (worker) {
    worker.terminate();
  }
  worker = null;
  proxy = null;
}
