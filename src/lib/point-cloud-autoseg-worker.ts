// Web Worker module: runs the auto-segmentation pipeline (invalid mask →
// RANSAC plane → voxel-grid clustering) off the main thread so multi-million
// point clouds don't freeze the editor UI. Result typed arrays are transferred
// (zero-copy) back to the caller.

import {expose, transfer} from 'comlink';

import {
  autoSegment,
  type AutoSegmentParams,
  type AutoSegmentResult,
} from '@/lib/point-cloud-autoseg';

const api = {
  run(positions: Float32Array, params: AutoSegmentParams): AutoSegmentResult {
    const result = autoSegment(positions, params);
    const transfers = new Set<ArrayBuffer>();
    transfers.add(result.clusterIds.buffer as ArrayBuffer);
    if (result.invalidMask) transfers.add(result.invalidMask.buffer as ArrayBuffer);
    if (result.planeMask) transfers.add(result.planeMask.buffer as ArrayBuffer);
    return transfer(result, [...transfers]);
  },
};

export type PointCloudAutosegWorkerApi = typeof api;

expose(api);
