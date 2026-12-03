import {buildSampleCvpPreview} from '@/lib/cvp-preview';
import type {ReplaceAnnotationsItem} from '@/types/annotation';
import type {ClassDef, Sample} from '@/types/dataset';

/**
 * 원본 데이터 창이 보이는 내용. 포인트 클라우드를 나타내는 내보내기 형식은 CVP 하나뿐이라
 * (COCO · Pascal VOC · YOLO · LabelMe 는 2D 이미지, CVAT · MOT 는 동영상 형식) CVP 만 만든다.
 */
export interface FormatPreview {
  /** 들여쓴 JSON. */
  content: string;
  /** File name used by the download action (already includes the extension). */
  downloadName: string;
}

type FormatSample = Pick<
  Sample,
  'name' | 'sample_type' | 'dataset_id' | 'width' | 'height'
>;
type FormatClass = Pick<ClassDef, 'id' | 'name' | 'color' | 'geometry_type'>;

function stripExt(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/** Convert a single sample's annotations into the CVP preview. */
export function buildFormatPreview(
  sample: FormatSample,
  classes: FormatClass[],
  items: ReplaceAnnotationsItem[]
): FormatPreview {
  return {
    content: JSON.stringify(buildSampleCvpPreview(sample, classes, items), null, 2),
    downloadName: `${stripExt(sample.name)}.cvp.json`,
  };
}
