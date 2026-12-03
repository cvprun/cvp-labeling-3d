// Main-thread entry to the point cloud parsing worker. The input buffer is
// structured-cloned (not transferred) so the caller's copy stays usable for
// re-parses; the parsed arrays come back zero-copy. Falls back to in-thread
// parsing where Workers are unavailable (tests, SSR).

import {wrap, type Remote} from 'comlink';

import {loadPointCloud} from '@/lib/point-cloud-load';
import type {ParsedPointCloud} from '@/lib/point-cloud-parse';
import type {PointCloudWorkerApi} from '@/lib/point-cloud-worker';

let proxy: Remote<PointCloudWorkerApi> | null = null;
let worker: Worker | null = null;

function getWorker(): Remote<PointCloudWorkerApi> {
  if (proxy) {
    return proxy;
  }
  worker = new Worker(new URL('@/lib/point-cloud-worker.ts', import.meta.url), {
    type: 'module',
    name: 'point-cloud-parser',
  });
  proxy = wrap<PointCloudWorkerApi>(worker);
  return proxy;
}

/** Parse point cloud bytes off the main thread (in-thread fallback). */
export async function parsePointCloudOffThread(
  buffer: ArrayBuffer,
  fileName: string
): Promise<ParsedPointCloud> {
  if (typeof Worker === 'undefined') {
    return loadPointCloud(buffer, fileName);
  }
  try {
    return await getWorker().parse(buffer, fileName);
  } catch (err) {
    // A worker bootstrap failure (CSP, bundling) shouldn't break loading —
    // parse errors themselves also surface here and re-throw identically.
    terminatePointCloudWorker();
    if (err instanceof Error && /worker/i.test(err.message)) {
      return loadPointCloud(buffer, fileName);
    }
    throw err;
  }
}

export function terminatePointCloudWorker() {
  if (worker) {
    worker.terminate();
  }
  worker = null;
  proxy = null;
}
