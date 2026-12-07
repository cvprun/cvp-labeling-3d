/**
 * 샘플 메타데이터(`metadata.texture` · `metadata.octree` · 시퀀스의 `metadata.frames`)를 읽는 순수 함수와 그 타입. 앱의 `lib/samples.ts` ·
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

/** 시퀀스의 재생 속도(`metadata.fps`)가 없을 때 쓰는 값. 라이다는 대개 10 Hz 다. */
export const DEFAULT_SEQUENCE_FPS = 10;

/** 시퀀스의 한 프레임(`metadata.frames[i]`). 이름의 확장자로 형식을 가린다. */
export interface SequenceFrameMeta {
  name: string;
  /** 프레임의 시각(초). 선택이다. */
  timestamp?: number;
}

/** 프레임이 여럿인 포인트 클라우드 샘플(docs/guides/host-port.md "시퀀스"). */
export interface SampleSequenceMeta {
  frameCount: number;
  fps: number;
  frames: SequenceFrameMeta[];
}

/** 시퀀스로 보이는데 꼴이 맞지 않는 까닭. 편집기는 단일 클라우드로 열지 않고 오류를 보인다. */
export type SequenceMetaProblem = 'frameCount' | 'frames' | 'frameName';

export type SequenceMetaResult =
  {ok: true; meta: SampleSequenceMeta} | {ok: false; problem: SequenceMetaProblem};

/**
 * 샘플이 시퀀스인지 가린다. `frame_count` 가 없으면(null) 단일 클라우드라 null 이다. 있으면 1 이상의 정수여야 하고
 * `metadata.frames` 가 그 길이만큼 이름을 가져야 한다. `frame_index` 값의 있고 없음으로는 가리지 않는다(단일
 * 샘플에도 가져온 행에 값이 있을 수 있다).
 */
export function sampleSequenceMeta(sample: {
  frame_count?: number | null;
  metadata?: Record<string, unknown> | null;
}): SequenceMetaResult | null {
  const count = sample.frame_count;
  if (count === null || count === undefined) return null;
  if (!Number.isInteger(count) || count < 1) return {ok: false, problem: 'frameCount'};
  const raw = sample.metadata?.frames;
  if (!Array.isArray(raw) || raw.length !== count)
    return {ok: false, problem: 'frames'};
  const frames: SequenceFrameMeta[] = [];
  for (const item of raw as unknown[]) {
    const frame =
      item && typeof item === 'object' ? (item as Record<string, unknown>) : null;
    if (!frame || typeof frame.name !== 'string' || frame.name.trim() === '') {
      return {ok: false, problem: 'frameName'};
    }
    frames.push(
      typeof frame.timestamp === 'number' && Number.isFinite(frame.timestamp)
        ? {name: frame.name, timestamp: frame.timestamp}
        : {name: frame.name}
    );
  }
  const fps = sample.metadata?.fps;
  return {
    ok: true,
    meta: {
      frameCount: count,
      fps:
        typeof fps === 'number' && Number.isFinite(fps) && fps > 0
          ? fps
          : DEFAULT_SEQUENCE_FPS,
      frames,
    },
  };
}
