// Web Worker module: builds the CVPO octree derivative off the main thread so
// converting a hundreds-of-MB point cloud at upload time doesn't freeze the
// UI. LAS files stream via File.slice (out-of-core); other formats decode
// fully first. The assembled file parts transfer (zero-copy) back to the
// caller for Blob upload.

import {expose, transfer} from 'comlink';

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
import type {OctreeBuildOptions} from '@/lib/point-cloud-octree-build';

/** Buffers backing a decoded node, for zero-copy transfer out of the worker. */
function nodeBuffers(points: CvpoNodePoints): ArrayBuffer[] {
  const buffers = new Set<ArrayBuffer>();
  for (const column of [
    points.x,
    points.y,
    points.z,
    points.r,
    points.g,
    points.b,
    points.intensity,
    points.classification,
    points.origIndex,
  ]) {
    if (column) {
      buffers.add(column.buffer as ArrayBuffer);
    }
  }
  return [...buffers];
}

const api = {
  async build(
    file: Blob,
    fileName: string,
    options: Omit<OctreeBuildOptions, 'onProgress'>,
    onProgress?: CvpoProgressCallback
  ): Promise<CvpoBuildOutput> {
    const result = await buildCvpoFromFile(file, fileName, options, onProgress);
    return transfer(result, result.parts);
  },

  /** Decode one LOD node chunk off the main thread. */
  async decodeNode(
    chunk: ArrayBuffer,
    pointCount: number,
    dimensions: CvpoDimensions
  ): Promise<CvpoNodePoints> {
    const points = await decodeNodeChunk(chunk, pointCount, dimensions);
    return transfer(points, nodeBuffers(points));
  },
};

export type PointCloudCvpoWorkerApi = typeof api;

expose(api);
