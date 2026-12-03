// Web Worker module: parses point cloud files off the main thread so large
// PLY/PCD/ASCII/npy/zip payloads don't freeze the editor UI. The result's
// typed-array buffers are transferred (zero-copy) back to the caller.

import {expose, transfer} from 'comlink';

import {loadPointCloud} from '@/lib/point-cloud-load';
import type {ParsedPointCloud} from '@/lib/point-cloud-parse';

const api = {
  async parse(buffer: ArrayBuffer, fileName: string): Promise<ParsedPointCloud> {
    const parsed = await loadPointCloud(buffer, fileName);
    // Dedup: arrays may share one backing buffer depending on the parser.
    const transfers = new Set<ArrayBuffer>();
    transfers.add(parsed.positions.buffer as ArrayBuffer);
    if (parsed.colors) transfers.add(parsed.colors.buffer as ArrayBuffer);
    if (parsed.intensity) transfers.add(parsed.intensity.buffer as ArrayBuffer);
    if (parsed.uv) transfers.add(parsed.uv.buffer as ArrayBuffer);
    return transfer(parsed, [...transfers]);
  },
};

export type PointCloudWorkerApi = typeof api;

expose(api);
