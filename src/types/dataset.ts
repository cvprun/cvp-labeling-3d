/**
 * 3D 편집기의 도메인 타입(어노테이션 · 샘플 · 클래스 · 태그). 앱의 `types/dataset.ts` 를 가져오지 않는다.
 * host 가 주는 행이 이 꼴을 만족하는지는 앱의 route 파일(host 묶음)에서 tsc 가 본다
 * (docs/guides/editor-boundary.md).
 */

export type SampleStatus = 'unlabeled' | 'in_progress' | 'labeled' | 'reviewed';

/**
 * 3D 편집기가 그리고 고치는 지오메트리. 서버의 행에는 이 밖의 값도 올 수 있다. 그런 행은 편집하지 않고
 * 저장할 때 받은 그대로 돌려보낸다.
 */
export type GeometryType =
  | 'cuboid'
  | 'point_segmentation'
  | 'polyline_3d'
  | 'polygon_3d'
  | 'point_3d'
  | 'keypoints_3d'
  | 'classification';

/** 클래스가 고르는 지오메트리. `any` 클래스는 어느 도구로도 그린다. */
export type ClassGeometryType = GeometryType | 'any';

export type TagValueType = 'none' | 'string' | 'number' | 'oneof';

export type TagApplicableTo = 'sample' | 'annotation' | 'both';

export interface Sample {
  id: string;
  dataset_id: string;
  name: string;
  sample_type: string;
  storage_key: string;
  mime_type: string;
  file_size: number;
  width: number | null;
  height: number | null;
  duration: number | null;
  frame_count: number | null;
  metadata: Record<string, unknown>;
  status: SampleStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/** host 가 주는 클래스 행. 지오메트리는 편집기가 좁힌다({@link ClassDef}). */
export interface ClassRow {
  id: string;
  dataset_id: string;
  name: string;
  color: string;
  geometry_type: string;
  hotkey: string | null;
  settings: Record<string, unknown>;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

/** 3D 편집기가 쓰는 클래스. 지오메트리가 {@link ClassGeometryType} 인 행이다. */
export interface ClassDef extends Omit<ClassRow, 'geometry_type'> {
  geometry_type: ClassGeometryType;
}

/** A single joint in a keypoint skeleton preset (schematic editor position). */
export interface KeypointPresetNode {
  /** Joint label (e.g. "left_eye"). */
  name: string;
  /** Schematic x position in the editor canvas. */
  x: number;
  /** Schematic y position in the editor canvas. */
  y: number;
  /**
   * Schematic z (depth) position, edited in the 3D viewport. Absent on presets
   * made for 2D; treated as 0 when the node has no z yet.
   */
  z?: number;
}

/**
 * Project-scoped, reusable keypoint skeleton template. Defined graphically and
 * applied to keypoints_3d classes (copied into settings.skeleton).
 * Schema owner: postgres/510-datasets/450-keypoint_presets/
 */
export interface KeypointPreset {
  id: string;
  project_id: string;
  name: string;
  /** URL 슬러그. NULL 이면 UUID 로만 접근한다. 링크는 `slug ?? id`. */
  slug: string | null;
  description: string | null;
  /** 3 = applies to `keypoints_3d` classes. 3D 편집기는 3 인 프리셋만 고른다. */
  dimensions: 2 | 3;
  nodes: KeypointPresetNode[];
  /** Bones as [from, to] node-index pairs. */
  edges: Array<[number, number]>;
  color: string;
  /** Joint diameter (schematic px) applied when placing the skeleton. */
  point_size: number;
  /** Bone stroke width (schematic px) applied when placing the skeleton. */
  line_width: number;
  created_at: string;
  updated_at: string;
}

export interface TagMeta {
  id: string;
  dataset_id: string;
  name: string;
  color: string;
  value_type: TagValueType;
  applicable_to: TagApplicableTo;
  possible_values: string[] | null;
  created_at: string;
  updated_at: string;
}

/**
 * COCO-style keypoint visibility. 0 = absent (not in the image; coordinates are
 * parked and the joint renders as a faint ghost), 1 = occluded (present but
 * hidden; positioned, rendered dimmed), 2 = visible.
 */
export type KeypointVisibility = 0 | 1 | 2;

export interface CuboidGeometry {
  position: [number, number, number];
  dimensions: [number, number, number];
  rotation: [number, number, number];
}

/**
 * 3D 포인트 클라우드 per-point 분할. 포인트 인덱스 순서의 멤버십을 RLE 로
 * 인코딩하며, count 는 디코딩에 필요한 전체 포인트 수.
 */
export interface PointSegmentationGeometry {
  /** 포인트 순서 멤버십(0/1)의 run-length 인코딩(base64). */
  rle: string;
  /** 클라우드 전체 포인트 수(디코딩 길이). */
  count: number;
  /** 인스턴스 구분 id (1부터). 없으면 시맨틱 전용 마스크. */
  instanceId?: number;
}

/** 3D 단일 좌표 (랜드마크). */
export interface Point3DGeometry {
  x: number;
  y: number;
  z: number;
}

/** 3D 폴리라인 (차선·경계). */
export interface Polyline3DGeometry {
  points: Array<[number, number, number]>;
}

/** 3D 폴리곤 (주행가능영역 등). exterior 는 닫힌 링으로 해석. */
export interface Polygon3DGeometry {
  exterior: Array<[number, number, number]>;
}

export interface Keypoint3DNode {
  name?: string;
  x: number;
  y: number;
  z: number;
  /** COCO visibility: 0 absent, 1 occluded, 2 visible. Read via `nodeVisibility()`. */
  visibility: KeypointVisibility;
}

/** 3D 키포인트 집합 + 스켈레톤 엣지. */
export interface Keypoints3DGeometry {
  nodes: Keypoint3DNode[];
  edges?: Array<[number, number]>;
}

export type AnnotationGeometry =
  | CuboidGeometry
  | PointSegmentationGeometry
  | Point3DGeometry
  | Polyline3DGeometry
  | Polygon3DGeometry
  | Keypoints3DGeometry
  | Record<string, never>;

/**
 * host 가 주는 어노테이션 행. `geometry_type` 이 {@link GeometryType} 이 아닌 행은 편집하지 않고 저장할
 * 때 받은 그대로 돌려보낸다.
 */
export interface AnnotationRow {
  id: string;
  sample_id: string;
  class_id: string;
  geometry_type: string;
  geometry: unknown;
  frame_index: number | null;
  track_id: string | null;
  is_locked: boolean;
  is_hidden: boolean;
  /** 샘플 내 표시/그리기 순서. 오름차순 = 뒤 → 앞 (큰 값이 위에 그려짐). */
  sort_order: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/** 3D 편집기가 고치는 어노테이션 행. */
export interface Annotation extends Omit<AnnotationRow, 'geometry_type' | 'geometry'> {
  geometry_type: GeometryType;
  geometry: AnnotationGeometry;
}

export interface SampleTag {
  id: string;
  sample_id: string;
  tag_meta_id: string;
  value: string | null;
  frame_index: number | null;
  frame_end: number | null;
}

export interface AnnotationTag {
  id: string;
  annotation_id: string;
  tag_meta_id: string;
  value: string | null;
}

/** 라벨링 리뷰 이슈의 처리 상태. */
export type IssueStatus = 'open' | 'resolved';

/**
 * sample의 한 지점에 핀으로 고정되는 리뷰 이슈(코멘트 스레드). 어노테이션에
 * 대한 의견·지적을 남기는 용도. list_sample_issues / create_issue /
 * update_issue_status RPC가 투영하는 형태 (작성자 email + 코멘트 개수 포함).
 */
export interface Issue {
  id: string;
  sample_id: string;
  author_id: string;
  author_email: string | null;
  pos_x: number;
  pos_y: number;
  /** 포인트 클라우드 sample의 월드 좌표 깊이 축. 깊이 없이 찍힌 이슈면 null. */
  pos_z: number | null;
  frame_index: number | null;
  status: IssueStatus;
  resolved_by: string | null;
  resolved_at: string | null;
  comment_count: number;
  created_at: string;
  updated_at: string;
}

/** 이슈에 달린 개별 코멘트(대화). list_issue_comments / add_issue_comment 투영. */
export interface IssueComment {
  id: string;
  issue_id: string;
  author_id: string;
  author_email: string | null;
  body: string;
  created_at: string;
  updated_at: string;
}
