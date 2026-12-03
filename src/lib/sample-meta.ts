/**
 * 샘플 메타데이터(`metadata.texture` · `metadata.octree`)를 읽는 순수 함수와 그 타입. 앱의 `lib/samples.ts` ·
 * `lib/sample-octree.ts` 에서 편집기가 쓰는 것만 옮긴 사본이다(docs/guides/editor-boundary.md).
 */

/** One 2D↔3D correspondence: a texture pixel paired with a cloud point. */
export interface TextureCorrespondence {
  /** World coordinates of the picked cloud point. */
  world: [number, number, number];
  /** Pixel coordinates in the texture image (top-left origin, +y down). */
  px: [number, number];
}

/**
 * Projective texture registration for a cloud without native UVs: the pixel↔
 * point correspondences the client re-solves into a camera matrix (and thus
 * per-point UVs) on load. Stored small and editable rather than baking the UV
 * array.
 */
export interface TextureRegistration {
  imageWidth: number;
  imageHeight: number;
  points: TextureCorrespondence[];
}

/** Texture attachment facts recorded in a point cloud sample's metadata. */
export interface SampleTextureMeta {
  name: string;
  storage_key: string;
  mime_type: string;
  file_size: number;
  /** Projective UV registration when the cloud carries no native UVs. */
  registration?: TextureRegistration;
}

/** The sample's texture attachment metadata, or null when it has none. */
export function sampleTextureMeta(
  metadata: Record<string, unknown> | null | undefined
): SampleTextureMeta | null {
  const texture = metadata?.texture as SampleTextureMeta | undefined;
  return texture && typeof texture.storage_key === 'string' ? texture : null;
}

/** Octree derivative recorded in a point cloud sample's metadata. */
export interface SampleOctreeMeta {
  /** Octree object key (a derived file alongside the source, not a sample row). */
  storage_key: string;
  /** Derivative format: COPC (legacy agent-built) or browser-built CVPO. */
  format?: 'copc' | 'cvpo';
  /** COPC file name. */
  name?: string;
  file_size?: number;
  /** Total point count in the COPC. */
  point_count?: number;
  /** Octree node count (CVPO records it at build time). */
  node_count?: number;
  /** Root octree cube edge length in world units. */
  span?: number;
  /** Axis-aligned bounds computed at build time. */
  bounds?: Record<string, number> | null;
  /** Extra dimension carrying the original read order for edit remapping. */
  orig_index_dim?: string;
}

/** The sample's COPC/octree derivative metadata, or null when it has none. */
export function sampleOctreeMeta(
  metadata: Record<string, unknown> | null | undefined
): SampleOctreeMeta | null {
  const octree = metadata?.octree as SampleOctreeMeta | undefined;
  return octree && typeof octree.storage_key === 'string' ? octree : null;
}

/**
 * True when the editor should open this sample through its CVPO octree
 * (streaming LOD) instead of downloading the whole original: whenever the
 * octree exists, regardless of size. Streaming is view-only (editing tools
 * stay on the full-load path), so the editor offers an explicit per-sample
 * "load full file" switch instead of a size threshold.
 */
export function shouldStreamOctree(sample: {
  metadata?: Record<string, unknown> | null;
}): boolean {
  return sampleOctreeMeta(sample.metadata)?.format === 'cvpo';
}

/** True when a registration has enough correspondences to solve a camera. */
export function isRegistrationSolvable(
  reg: TextureRegistration | null | undefined
): reg is TextureRegistration {
  return (
    !!reg &&
    reg.imageWidth > 0 &&
    reg.imageHeight > 0 &&
    Array.isArray(reg.points) &&
    reg.points.length >= 6
  );
}

/**
 * Merge a texture registration into the sample's metadata (pass null to clear
 * it), preserving the rest of metadata.texture. Returns the new metadata
 * object to hand to update_sample; returns it unchanged when there is no
 * texture attachment to register against.
 */
export function metadataWithRegistration(
  metadata: Record<string, unknown> | null | undefined,
  registration: TextureRegistration | null
): Record<string, unknown> {
  const base = {...(metadata ?? {})};
  const texture = base.texture as SampleTextureMeta | undefined;
  if (!texture || typeof texture.storage_key !== 'string') {
    return base;
  }
  const nextTexture: SampleTextureMeta = {...texture};
  if (registration) {
    nextTexture.registration = registration;
  } else {
    delete nextTexture.registration;
  }
  base.texture = nextTexture;
  return base;
}
