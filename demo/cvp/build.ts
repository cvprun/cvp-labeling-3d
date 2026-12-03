/**
 * 메모리의 작업 → CVP 네이티브 매니페스트(`cvp.json`). labeling.cvp.run 의 내보내기(`src/worker/formats/cvp.ts`)와
 * 같은 꼴에 어노테이션의 `track_id` 와 클래스의 `hotkey` 를 더했다. labeling 의 CVP 업로드가 같은 파일을 읽는다
 * (모르는 칸은 무시한다). 클래스의 `settings` 에는 키포인트 뼈대가 있다. 치수선 · 가이드는 `x_labeling_3d` 칸에
 * 샘플 이름별로 싣는다(새로 고침에 사라지지 않게).
 */
import type {
  AnnotationRow,
  ClassRow,
  Dimension,
  Guide,
  Sample,
} from '@cvprun/labeling-3d';

export const CVP_DATASET = {id: 'local', name: 'cvp-labeling-3d'} as const;

/** `x_labeling_3d` 의 한 줄(치수선 · 가이드 행에서 id · 샘플 · 시각을 뺀 것). */
export interface CvpSideItem {
  kind: string;
  geometry: Record<string, unknown>;
  label: string | null;
  is_hidden: boolean;
  is_locked: boolean;
}

export interface CvpSampleExtras {
  dimensions: CvpSideItem[];
  guides: CvpSideItem[];
}

export interface CvpBundle {
  version: '1.0';
  exported_at: string;
  dataset: {id: string; name: string};
  classes: Array<{
    id: string;
    name: string;
    color: string;
    geometry_type: string;
    sort_order: number;
    settings: Record<string, unknown>;
    hotkey: string | null;
  }>;
  samples: Array<{
    id: string;
    name: string;
    storage_key: string;
    mime_type: string;
    width: number | null;
    height: number | null;
    sample_type: string;
  }>;
  annotations: Array<{
    sample_name: string;
    class_name: string;
    geometry_type: string;
    geometry: Record<string, unknown>;
    frame_index: number | null;
    track_id: string | null;
    is_locked: boolean;
    is_hidden: boolean;
  }>;
  /** 샘플 이름 → 치수선 · 가이드. 둘 다 없는 샘플은 싣지 않는다. */
  x_labeling_3d: Record<string, CvpSampleExtras>;
}

export interface CvpSource {
  samples: readonly Sample[];
  classes: readonly ClassRow[];
  annotations: Readonly<Record<string, readonly AnnotationRow[]>>;
  dimensions: Readonly<Record<string, readonly Dimension[]>>;
  guides: Readonly<Record<string, readonly Guide[]>>;
}

function sideItem(row: Dimension | Guide): CvpSideItem {
  return {
    kind: row.kind,
    geometry: row.geometry as unknown as Record<string, unknown>,
    label: row.label,
    is_hidden: row.is_hidden,
    is_locked: row.is_locked,
  };
}

function bySortOrder<T extends {sort_order: number}>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => a.sort_order - b.sort_order);
}

/** `sampleId` 를 주면 그 샘플만 담는다. */
export function buildCvp(
  source: CvpSource,
  options: {sampleId?: string; now?: Date} = {}
): CvpBundle {
  const samples = options.sampleId
    ? source.samples.filter(s => s.id === options.sampleId)
    : source.samples;
  const classById = new Map(source.classes.map(c => [c.id, c]));

  const annotations: CvpBundle['annotations'] = [];
  const extras: CvpBundle['x_labeling_3d'] = {};
  for (const sample of samples) {
    const dimensions = bySortOrder(source.dimensions[sample.id] ?? []).map(sideItem);
    const guides = bySortOrder(source.guides[sample.id] ?? []).map(sideItem);
    if (dimensions.length > 0 || guides.length > 0) {
      extras[sample.name] = {dimensions, guides};
    }
    for (const ann of source.annotations[sample.id] ?? []) {
      const cls = classById.get(ann.class_id);
      if (!cls) continue;
      annotations.push({
        sample_name: sample.name,
        class_name: cls.name,
        geometry_type: ann.geometry_type,
        geometry: (ann.geometry ?? {}) as Record<string, unknown>,
        frame_index: ann.frame_index,
        track_id: ann.track_id,
        is_locked: ann.is_locked,
        is_hidden: ann.is_hidden,
      });
    }
  }

  return {
    version: '1.0',
    exported_at: (options.now ?? new Date()).toISOString(),
    dataset: {...CVP_DATASET},
    classes: [...source.classes]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((c, i) => ({
        id: c.id,
        name: c.name,
        color: c.color,
        geometry_type: c.geometry_type,
        sort_order: i,
        settings: c.settings,
        hotkey: c.hotkey,
      })),
    samples: samples.map(s => ({
      id: s.id,
      name: s.name,
      storage_key: s.storage_key,
      mime_type: s.mime_type,
      width: s.width,
      height: s.height,
      sample_type: s.sample_type,
    })),
    annotations,
    x_labeling_3d: extras,
  };
}

/** 내려받을 파일 이름. */
export function cvpFileName(sampleName?: string): string {
  if (!sampleName) return 'cvp.json';
  const stem = sampleName.replace(/\.[^.]+$/, '');
  return `${stem}.cvp.json`;
}
