// Main-thread entry to the CVPO build worker. The input File is passed by
// reference (Files are cheaply structured-cloneable — the bytes stay on
// disk); the assembled CVPO parts come back zero-copy. Falls back to
// in-thread execution where Workers are unavailable (tests, SSR).

import {proxy, transfer, wrap, type Remote} from 'comlink';

import {
  decodeNodeChunk,
  type CvpoDimensions,
  type CvpoNodePoints,
} from '@/lib/point-cloud-cvpo';
import {
  buildCvpoFromFile,
  type CvpoBuildOutput,
  type CvpoProgressCallback,
} from '@/lib/point-cloud-cvpo-build';
import type {PointCloudCvpoWorkerApi} from '@/lib/point-cloud-cvpo-worker';
import type {OctreeBuildOptions} from '@/lib/point-cloud-octree-build';

let proxyApi: Remote<PointCloudCvpoWorkerApi> | null = null;
let worker: Worker | null = null;

function getWorker(): Remote<PointCloudCvpoWorkerApi> {
  if (proxyApi) {
    return proxyApi;
  }
  worker = new Worker(new URL('@/lib/point-cloud-cvpo-worker.ts', import.meta.url), {
    type: 'module',
    name: 'point-cloud-cvpo',
  });
  proxyApi = wrap<PointCloudCvpoWorkerApi>(worker);
  return proxyApi;
}

/** Build a CVPO octree derivative off the main thread (in-thread fallback). */
export async function buildCvpoOffThread(
  file: Blob,
  fileName: string,
  options: Omit<OctreeBuildOptions, 'onProgress'> = {},
  onProgress?: CvpoProgressCallback
): Promise<CvpoBuildOutput> {
  if (typeof Worker === 'undefined') {
    return buildCvpoFromFile(file, fileName, options, onProgress);
  }
  try {
    return await getWorker().build(
      file,
      fileName,
      options,
      onProgress ? proxy(onProgress) : undefined
    );
  } catch (err) {
    // A worker bootstrap failure (CSP, bundling) shouldn't break uploads —
    // build errors themselves also surface here and re-throw identically.
    terminateCvpoWorker();
    if (err instanceof Error && /worker/i.test(err.message)) {
      return buildCvpoFromFile(file, fileName, options, onProgress);
    }
    throw err;
  }
}

/** Decode one CVPO LOD node chunk off the main thread (in-thread fallback). */
export async function decodeCvpoNodeOffThread(
  chunk: ArrayBuffer,
  pointCount: number,
  dimensions: CvpoDimensions
): Promise<CvpoNodePoints> {
  if (typeof Worker === 'undefined') {
    return decodeNodeChunk(chunk, pointCount, dimensions);
  }
  try {
    // The chunk buffer is single-use (just fetched) — transfer, don't copy.
    return await getWorker().decodeNode(
      transfer(chunk, [chunk]),
      pointCount,
      dimensions
    );
  } catch (err) {
    terminateCvpoWorker();
    if (err instanceof Error && /worker/i.test(err.message)) {
      return decodeNodeChunk(chunk, pointCount, dimensions);
    }
    throw err;
  }
}

export function terminateCvpoWorker() {
  if (worker) {
    worker.terminate();
  }
  worker = null;
  proxyApi = null;
}
