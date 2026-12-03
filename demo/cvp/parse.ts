/**
 * CVP 네이티브 매니페스트(`cvp.json`) → 샘플별 어노테이션 + 클래스 힌트(색 · 도형 · 설정 · 단축키, 새로 만드는
 * 클래스에만 쓴다) + 샘플별 치수선 · 가이드(`x_labeling_3d`). labeling.cvp.run 의 `lib/dataset-import/cvp.ts`
 * (`parseCvpJson`)를 옮겼다. 어노테이션의 `track_id` · `is_locked` · `is_hidden`, 클래스의 `settings`(키포인트 뼈대)
 * · `hotkey`, `x_labeling_3d` 는 있으면 읽는다(labeling 의 파서는 읽지 않는다). 그 밖의 칸은 무시한다.
 */
import type {
  DimensionGeometry,
  DimensionKind,
  GuideGeometry,
  GuideKind,
  ReplaceDimensionsItem,
  ReplaceGuidesItem,
} from '@cvprun/labeling-3d';

export interface CvpItem {
  class_name: string;
  geometry_type: string;
  geometry: Record<string, unknown>;
  frame_index: number | null;
  track_id: string | null;
  is_locked: boolean;
  is_hidden: boolean;
}

export interface CvpClassHint {
  color?: string;
  geometry_type?: string;
  settings?: Record<string, unknown>;
  /** null 이면 단축키가 없는 클래스다. 칸이 없으면(labeling 의 CVP) 빈 단축키를 준다. */
  hotkey?: string | null;
}

export interface CvpDiagnostic {
  code: 'manifestInvalid' | 'badItem';
  reason?: string;
}

export interface CvpExtras {
  dimensions: ReplaceDimensionsItem[];
  guides: ReplaceGuidesItem[];
}

export interface ParsedCvp {
  /** 매니페스트의 샘플 순서. 어노테이션이 없는 샘플은 `items: []`. */
  samples: Array<{name: string; items: CvpItem[]}>;
  classHints: Record<string, CvpClassHint>;
  /** 샘플 이름 → 치수선 · 가이드. */
  extras: Record<string, CvpExtras>;
  diagnostics: CvpDiagnostic[];
}

const DIMENSION_KINDS: readonly string[] = ['aligned', 'axis', 'angle'];
const GUIDE_KINDS: readonly string[] = ['axis', 'segment'];

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** CVP 매니페스트처럼 보이는가(`annotations` 배열이 있다). */
export function looksLikeCvp(json: unknown): boolean {
  return Array.isArray(asRecord(json)?.annotations);
}

export function parseCvpJson(json: unknown): ParsedCvp {
  const diagnostics: CvpDiagnostic[] = [];
  const doc = asRecord(json);
  if (!doc || !Array.isArray(doc.annotations)) {
    diagnostics.push({code: 'manifestInvalid', reason: 'annotations'});
    return {samples: [], classHints: {}, extras: {}, diagnostics};
  }

  const classHints: Record<string, CvpClassHint> = {};
  for (const raw of Array.isArray(doc.classes) ? doc.classes : []) {
    const cls = asRecord(raw);
    if (!cls || typeof cls.name !== 'string') {
      continue;
    }
    const hint: CvpClassHint = {};
    if (typeof cls.color === 'string' && HEX_COLOR.test(cls.color)) {
      hint.color = cls.color;
    }
    if (typeof cls.geometry_type === 'string') {
      hint.geometry_type = cls.geometry_type;
    }
    const settings = asRecord(cls.settings);
    if (settings) {
      hint.settings = settings;
    }
    if (typeof cls.hotkey === 'string' && /^[0-9]$/.test(cls.hotkey)) {
      hint.hotkey = cls.hotkey;
    } else if (cls.hotkey === null) {
      hint.hotkey = null;
    }
    classHints[cls.name] = hint;
  }

  const bySample = new Map<string, CvpItem[]>();
  for (const raw of Array.isArray(doc.samples) ? doc.samples : []) {
    const sample = asRecord(raw);
    if (sample && typeof sample.name === 'string' && sample.name) {
      bySample.set(sample.name, bySample.get(sample.name) ?? []);
    }
  }
  for (const raw of doc.annotations) {
    const ann = asRecord(raw);
    const geometry = asRecord(ann?.geometry);
    if (
      !ann ||
      typeof ann.sample_name !== 'string' ||
      !ann.sample_name ||
      typeof ann.class_name !== 'string' ||
      typeof ann.geometry_type !== 'string' ||
      !geometry
    ) {
      diagnostics.push({code: 'badItem'});
      continue;
    }
    const list = bySample.get(ann.sample_name) ?? [];
    list.push({
      class_name: ann.class_name,
      geometry_type: ann.geometry_type,
      geometry,
      frame_index: typeof ann.frame_index === 'number' ? ann.frame_index : null,
      track_id: typeof ann.track_id === 'string' ? ann.track_id : null,
      is_locked: ann.is_locked === true,
      is_hidden: ann.is_hidden === true,
    });
    bySample.set(ann.sample_name, list);
  }

  return {
    samples: [...bySample.entries()].map(([name, items]) => ({name, items})),
    classHints,
    extras: parseExtras(doc.x_labeling_3d, diagnostics),
    diagnostics,
  };
}

/** 치수선 · 가이드 한 줄. 종류를 모르거나 도형이 없으면 null. 도형의 속은 편집기가 읽을 때 가린다. */
function sideItem(raw: unknown, kinds: readonly string[]) {
  const item = asRecord(raw);
  const geometry = asRecord(item?.geometry);
  if (
    !item ||
    typeof item.kind !== 'string' ||
    !kinds.includes(item.kind) ||
    !geometry
  ) {
    return null;
  }
  return {
    kind: item.kind,
    geometry,
    label: typeof item.label === 'string' ? item.label : null,
    is_hidden: item.is_hidden === true,
    is_locked: item.is_locked === true,
  };
}

function parseExtras(
  raw: unknown,
  diagnostics: CvpDiagnostic[]
): Record<string, CvpExtras> {
  const extras: Record<string, CvpExtras> = {};
  for (const [name, value] of Object.entries(asRecord(raw) ?? {})) {
    const entry = asRecord(value);
    if (!name || !entry) continue;
    const dimensions: ReplaceDimensionsItem[] = [];
    const guides: ReplaceGuidesItem[] = [];
    for (const rawItem of Array.isArray(entry.dimensions) ? entry.dimensions : []) {
      const item = sideItem(rawItem, DIMENSION_KINDS);
      if (!item) {
        diagnostics.push({code: 'badItem'});
        continue;
      }
      dimensions.push({
        ...item,
        kind: item.kind as DimensionKind,
        geometry: item.geometry as unknown as DimensionGeometry,
      });
    }
    for (const rawItem of Array.isArray(entry.guides) ? entry.guides : []) {
      const item = sideItem(rawItem, GUIDE_KINDS);
      if (!item) {
        diagnostics.push({code: 'badItem'});
        continue;
      }
      guides.push({
        ...item,
        kind: item.kind as GuideKind,
        geometry: item.geometry as unknown as GuideGeometry,
      });
    }
    extras[name] = {dimensions, guides};
  }
  return extras;
}

export function parseCvpText(text: string): ParsedCvp {
  try {
    return parseCvpJson(JSON.parse(text));
  } catch (err) {
    return {
      samples: [],
      classHints: {},
      extras: {},
      diagnostics: [
        {
          code: 'manifestInvalid',
          reason: err instanceof Error ? err.message : String(err),
        },
      ],
    };
  }
}
