import type {ReplaceAnnotationsItem} from '@/types/annotation';
import type {
  Annotation,
  AnnotationRow,
  ClassDef,
  ClassRow,
  GeometryType,
} from '@/types/dataset';

/**
 * 3D 편집기가 그리고 고치는 지오메트리. 서버의 `dataset_type_allows_geometry` 가 포인트 클라우드
 * 데이터셋에 허락하는 것과 같다. 클래스 편집 대화상자가 이 목록을 보인다.
 */
export const EDITOR_GEOMETRIES: readonly GeometryType[] = [
  'cuboid',
  'point_segmentation',
  'polyline_3d',
  'polygon_3d',
  'point_3d',
  'keypoints_3d',
  'classification',
];

/** 클래스를 새로 만들 때 먼저 골라 두는 지오메트리. */
export const DEFAULT_CLASS_GEOMETRY: GeometryType = 'cuboid';

/** 3D 편집기가 고치는 지오메트리인지. 아니면 그 행은 저장할 때 받은 그대로 돌려보낸다. */
export function isEditorGeometry(type: string): type is GeometryType {
  return (EDITOR_GEOMETRIES as readonly string[]).includes(type);
}

/** 3D 편집기가 쓰는 클래스인지. 포인트 클라우드 데이터셋의 클래스는 서버가 이 범위로 묶는다. */
export function isEditorClass(row: ClassRow): row is ClassDef {
  return row.geometry_type === 'any' || isEditorGeometry(row.geometry_type);
}

/** 3D 편집기가 고치는 어노테이션 행인지. */
export function isEditableRow(row: AnnotationRow): row is Annotation {
  return isEditorGeometry(row.geometry_type);
}

/**
 * 스토어에 싣는 행인지. `point_segmentation` 은 캔버스의 점 라벨이 맡으므로 스토어에 넣지 않고 저장할 때
 * 캔버스에서 모은다.
 */
export function isStoreRow(row: AnnotationRow): row is Annotation {
  return isEditableRow(row) && row.geometry_type !== 'point_segmentation';
}

/** 편집기가 고치지 않는 행을 저장 항목으로 옮긴다. 값은 받은 그대로다. */
export function keptSaveItem(row: AnnotationRow): ReplaceAnnotationsItem {
  return {
    classId: row.class_id,
    geometryType: row.geometry_type,
    geometry: row.geometry,
    frameIndex: row.frame_index,
    trackId: row.track_id,
    isLocked: row.is_locked,
    isHidden: row.is_hidden,
  };
}
