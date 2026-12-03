/**
 * 앱의 데이터셋 화면(업로드 · 라벨 필드 · 미리보기 · 내보내기)이 쓰는 포인트 클라우드 읽기 · 라벨 필드 lib.
 * 편집기 화면 부품은 내보내지 않는다(업로드 조각이 편집기를 통째로 받지 않게, docs/guides/editor-boundary.md).
 */
export {
  buildCvpoOffThread,
  terminateCvpoWorker,
} from '@/lib/point-cloud-cvpo-worker-proxy';
export {
  candidateLabelPropertyNames,
  histogramLabels,
  inferLabelFieldKind,
  inferLabelFieldKindByName,
  instanceItems,
  isRejection,
  labelFieldFromColumn,
  MAX_INSTANCE_ID,
  mergeHistograms,
  PLY_STANDARD_PROPERTIES,
  semanticItems,
  type LabelValueCount,
} from '@/lib/point-cloud-label-fields';
export {loadPointCloud} from '@/lib/point-cloud-load';
export {
  parseNpyArray,
  type ParsedPointCloud,
  type PointLabelFieldKind,
  type PointLabelFieldRejection,
} from '@/lib/point-cloud-parse';
export {
  PLY_HEADER_MAX_BYTES,
  readPlyIntProperty,
  scanPlyHeader,
  scanPlyHeaderFromBlob,
} from '@/lib/point-cloud-ply-header';
export {maskToRle, rleToMask} from '@/lib/point-cloud-segmentation';
export {parsePointCloudOffThread} from '@/lib/point-cloud-worker-proxy';
