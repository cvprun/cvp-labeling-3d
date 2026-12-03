// CVPO build entry shared by the Web Worker and the in-thread fallback:
// picks the right point source for the file type (streaming .las, wasm .laz,
// full parse otherwise) and runs the octree builder.

import type {CvpoHeader} from '@/lib/point-cloud-cvpo';
import {loadPointCloud} from '@/lib/point-cloud-load';
import {
  blobInput,
  buildCvpo,
  lasSource,
  lazSource,
  parsedCloudSource,
  type OctreeBuildOptions,
  type OctreeBuildStage,
  type OctreeBuildSource,
} from '@/lib/point-cloud-octree-build';

export interface CvpoBuildOutput {
  header: CvpoHeader;
  parts: ArrayBuffer[];
  nodeCount: number;
  byteLength: number;
}

export type CvpoProgressCallback = (stage: OctreeBuildStage, fraction: number) => void;

/** Build the CVPO derivative for a point-cloud file. */
export async function buildCvpoFromFile(
  file: Blob,
  fileName: string,
  options: Omit<OctreeBuildOptions, 'onProgress'> = {},
  onProgress?: CvpoProgressCallback
): Promise<CvpoBuildOutput> {
  const ext = fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase();
  const buildOptions: OctreeBuildOptions = {
    ...options,
    onProgress: onProgress ? (stage, f) => onProgress(stage, f) : undefined,
  };
  let source: OctreeBuildSource;
  if (ext === 'las') {
    source = await lasSource(blobInput(file));
  } else if (ext === 'laz') {
    source = await lazSource(await file.arrayBuffer());
  } else {
    const parsed = await loadPointCloud(await file.arrayBuffer(), fileName);
    source = parsedCloudSource(parsed);
  }
  const result = await buildCvpo(source, buildOptions);
  return {
    header: result.header,
    parts: result.parts,
    nodeCount: result.nodeCount,
    byteLength: result.byteLength,
  };
}
