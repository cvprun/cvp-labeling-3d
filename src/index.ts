/** 3D 편집기의 공개 진입점(docs/guides/host-port.md). */
export {default as Editor3D, type Editor3DProps} from '@/Editor3D';
export {default as EditorHostProvider} from '@/host/HostProvider';
export {editor3dI18n} from '@/i18n/resources';
export type {
  ClassInput,
  Editor3DHost,
  Editor3DIssuesFeature,
  Editor3DSampleStatusFeature,
  Editor3DSequenceFeature,
  Editor3DTagsFeature,
  Editor3DThumbnailFeature,
  HostMutateOptions,
  HostMutation,
  HostQuery,
  OctreeUploadStage,
  ReplaceDimensionsItem,
  ReplaceGuidesItem,
  SampleDownloadProgress,
  SaveErrorKind,
  TagMetaInput,
  ThumbnailTarget,
  UploadProgress,
} from '@/host/host';
export type {Editor3DHostFeatures} from '@/host/hooks';
export {
  DEFAULT_SEQUENCE_FPS,
  sampleSequenceMeta,
  type SampleSequenceMeta,
  type SequenceFrameMeta,
  type SequenceMetaProblem,
  type SequenceMetaResult,
} from '@/lib/sample-meta';
// host 가 주고받는 행과 입력.
export type {DatasetLockReason, ReplaceAnnotationsItem} from '@/types/annotation';
export type {
  AnnotationGeometry,
  AnnotationRow,
  AnnotationTag,
  ClassGeometryType,
  ClassRow,
  CuboidGeometry,
  GeometryType,
  Issue,
  IssueComment,
  IssueStatus,
  Keypoint3DNode,
  KeypointPreset,
  KeypointPresetNode,
  Keypoints3DGeometry,
  KeypointVisibility,
  Point3DGeometry,
  PointSegmentationGeometry,
  Polygon3DGeometry,
  Polyline3DGeometry,
  Sample,
  SampleStatus,
  SampleTag,
  TagApplicableTo,
  TagMeta,
  TagValueType,
} from '@/types/dataset';
// 치수선 · 가이드(샘플마다 따로 저장하는 행).
export type {
  Dimension,
  DimensionAxis,
  DimensionGeometry,
  DimensionKind,
  DimensionPlane,
  DimensionPoint,
  DimensionTextOffset,
} from '@/types/dimension';
export type {
  Guide,
  GuideAxis,
  GuideGeometry,
  GuideKind,
  GuidePoint,
} from '@/types/guide';
