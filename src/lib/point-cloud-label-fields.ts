/**
 * 파일이 실어 온 per-point 정수 필드를 라벨 후보로 판정하고, 확정된 매핑을
 * `point_segmentation` 어노테이션으로 바꾼다 —
 * `docs/plans/point-cloud-upload-format-roadmap.md` §4.4.
 *
 * 판정은 **선언 타입이 아니라 값**으로 한다(D5). CloudCompare·Open3D·PDAL 모두
 * 정수 필드를 float 로 쓰고 미할당을 NaN 으로 두기 때문에, `property float` 을
 * 이유로 후보에서 빼면 실사용 파일이 전멸한다.
 */

import type {ReplaceAnnotationsItem} from '@/types/annotation';
import type {
  PointLabelField,
  PointLabelFieldKind,
  PointLabelFieldRejection,
} from '@/lib/point-cloud-parse';
import type {PlyIntColumn, PlyProperty} from '@/lib/point-cloud-ply-header';
import {maskToRle} from '@/lib/point-cloud-segmentation';

/** 매핑 다이얼로그가 감당하는 고유값 수(에디터의 기존 상한과 같은 값). */
export const LABEL_FIELD_MAX_DISTINCT = 256;

/** 캔버스가 인스턴스 id 로 인정하는 범위(0 < id < 65536). */
export const MAX_INSTANCE_ID = 65535;

/** 좌표·색·법선·텍스처·강도 — 라벨 후보가 될 수 없는 표준 PLY 속성 (D4). */
export const PLY_STANDARD_PROPERTIES: ReadonlySet<string> = new Set([
  'x',
  'y',
  'z',
  'red',
  'green',
  'blue',
  'alpha',
  'diffuse_red',
  'diffuse_green',
  'diffuse_blue',
  'nx',
  'ny',
  'nz',
  's',
  't',
  'u',
  'v',
  'texture_u',
  'texture_v',
  'intensity',
  'scalar_intensity',
  'scalar_Intensity',
]);

/** 이름으로 라벨이 아님이 분명한 것들(스캔 출처·병합 순서 따위). */
const INDEX_HINTS = [
  'originalcloudindex',
  'cloudindex',
  'index',
  'source',
  'pointsourceid',
  'sourceid',
  'scan',
  'scanid',
];

const INSTANCE_HINTS = ['instance', 'inst', 'object', 'objid', 'treeid', 'itemid'];

const SEMANTIC_HINTS = [
  'classification',
  'class',
  'label',
  'labels',
  'segment',
  'segmentid',
  'semantic',
  'category',
];

/** 기본 필드 선택 우선순위(D7). 앞에 있을수록 먼저 고른다. */
const NAME_PRIORITY = [
  'classification',
  'class',
  'label',
  'labels',
  'segment',
  'segment_id',
  'instance_label',
  'semantic',
  'category',
];

/** 이름 비교용 정규화: 소문자 → `scalar_` 접두 제거. */
function baseName(name: string): string {
  const lower = name.toLowerCase();
  return lower.startsWith('scalar_') ? lower.slice('scalar_'.length) : lower;
}

/** 힌트 비교용: 구분 문자까지 뗀다(`instance_label` → `instancelabel`). */
function squashed(name: string): string {
  return baseName(name).replace(/[\s_-]/g, '');
}

/**
 * 이름만으로 정할 수 있는 축(D6). 순서가 의미를 정한다 — `instance_label` 은
 * instance·semantic 힌트에 모두 걸리는데, 실측 파일에서 그 값은 병합된 개별
 * 스캔(=인스턴스)이라 instance 를 먼저 본다.
 *
 * 이름이 아무것도 말해 주지 않으면 `null`. 헤더만 읽은 단계에서는 고유값 수를
 * 모르므로, 모르는 것을 아는 척하지 않고 그대로 `null` 을 들고 간다.
 */
export function inferLabelFieldKindByName(name: string): PointLabelFieldKind | null {
  const key = squashed(name);
  if (INDEX_HINTS.some(hint => key === hint || key.endsWith(hint))) {
    return 'index';
  }
  if (INSTANCE_HINTS.some(hint => key.includes(hint))) {
    return 'instance';
  }
  if (SEMANTIC_HINTS.some(hint => key.includes(hint))) {
    return 'semantic';
  }
  return null;
}

/**
 * 축 추정(D6). 이름이 말해 주지 않으면 카디널리티로 짐작한다 — 클래스는 적고
 * 인스턴스는 많다. 사용자가 다이얼로그에서 바꾼다.
 */
export function inferLabelFieldKind(
  name: string,
  distinct: number
): PointLabelFieldKind {
  return inferLabelFieldKindByName(name) ?? (distinct <= 64 ? 'semantic' : 'instance');
}

/** 표준 속성·list 를 뺀 라벨 후보 이름 (파일 순서). */
export function candidateLabelPropertyNames(
  properties: readonly PlyProperty[]
): string[] {
  return properties
    .filter(
      property =>
        property.type !== 'list' && !PLY_STANDARD_PROPERTIES.has(property.name)
    )
    .map(property => property.name);
}

function rejection(
  name: string,
  reason: PointLabelFieldRejection['reason'],
  detail?: string
): PointLabelFieldRejection {
  return detail ? {name, reason, detail} : {name, reason};
}

export function isRejection(
  value: PointLabelField | PointLabelFieldRejection
): value is PointLabelFieldRejection {
  return 'reason' in value;
}

/**
 * 값으로 라벨 후보 여부를 정한다(D5). 통과하면 필드, 아니면 사유. 비유한 값은
 * `-1`(미분류)로 접는다.
 */
export function toLabelField(
  name: string,
  raw: ArrayLike<number>,
  count: number
): PointLabelField | PointLabelFieldRejection {
  if (raw.length !== count) {
    return rejection(name, 'countMismatch', `${raw.length} / ${count}`);
  }
  const values = new Int32Array(count);
  const seen = new Set<number>();
  for (let i = 0; i < count; i += 1) {
    const value = raw[i];
    if (!Number.isFinite(value)) {
      values[i] = -1;
      seen.add(-1);
      continue;
    }
    if (!Number.isInteger(value)) {
      return rejection(name, 'fractional', String(value));
    }
    if (value < -2147483648 || value > 2147483647) {
      return rejection(name, 'outOfRange', String(value));
    }
    values[i] = value;
    seen.add(value);
    if (seen.size > LABEL_FIELD_MAX_DISTINCT) {
      return rejection(name, 'tooManyDistinct', `> ${LABEL_FIELD_MAX_DISTINCT}`);
    }
  }
  return {
    name,
    values,
    distinct: seen.size,
    kind: inferLabelFieldKind(name, seen.size),
  };
}

/**
 * 얇은 PLY 리더가 이미 센 집계로 같은 판정을 내린다. 값 배열을 두 번 훑지
 * 않으려고 별도 경로를 둔다.
 */
export function labelFieldFromColumn(
  name: string,
  column: PlyIntColumn
): PointLabelField | PointLabelFieldRejection {
  if (column.fractional > 0) {
    return rejection(name, 'fractional', `${column.fractional}`);
  }
  if (column.outOfRange > 0) {
    return rejection(name, 'outOfRange', `${column.outOfRange}`);
  }
  const seen = new Set<number>();
  for (const value of column.values) {
    seen.add(value);
    if (seen.size > LABEL_FIELD_MAX_DISTINCT) {
      return rejection(name, 'tooManyDistinct', `> ${LABEL_FIELD_MAX_DISTINCT}`);
    }
  }
  return {
    name,
    values: column.values,
    distinct: seen.size,
    kind: inferLabelFieldKind(name, seen.size),
  };
}

/**
 * 기본으로 고를 필드(D7). `index` 로 추정된 필드는 뒤로 밀지만, 그것뿐이면
 * 돌려준다 — 사용자가 고를 수 있어야 한다.
 */
export function pickDefaultLabelField(
  fields: readonly PointLabelField[]
): PointLabelField | null {
  if (fields.length === 0) {
    return null;
  }
  const score = (field: PointLabelField): number => {
    const rank = NAME_PRIORITY.indexOf(baseName(field.name));
    const named = rank >= 0 ? rank : NAME_PRIORITY.length;
    // index 는 라벨이 아닐 가능성이 높으니 모든 이름 점수 뒤로.
    return field.kind === 'index' ? named + NAME_PRIORITY.length + 1 : named;
  };
  return [...fields].sort((a, b) => score(a) - score(b))[0];
}

/** 히스토그램 한 항목: 값과 그 값을 가진 점 개수. */
export interface LabelValueCount {
  value: number;
  count: number;
}

/** 값별 개수, 값 오름차순. */
export function histogramLabels(values: ArrayLike<number>): LabelValueCount[] {
  const counts = new Map<number, number>();
  for (let i = 0; i < values.length; i += 1) {
    counts.set(values[i], (counts.get(values[i]) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([value, count]) => ({value, count}))
    .sort((a, b) => a.value - b.value);
}

/** 배치 전체의 값 합집합(개수는 합산). */
export function mergeHistograms(
  a: readonly LabelValueCount[],
  b: readonly LabelValueCount[]
): LabelValueCount[] {
  const counts = new Map<number, number>();
  for (const entry of [...a, ...b]) {
    counts.set(entry.value, (counts.get(entry.value) ?? 0) + entry.count);
  }
  return [...counts.entries()]
    .map(([value, count]) => ({value, count}))
    .sort((a2, b2) => a2.value - b2.value);
}

/** 값 → 클래스 id. `null` 은 건너뜀. */
export type LabelMapping = Record<number, string | null>;

/**
 * 매핑 기본값(D6). 음수는 미분류라 건너뛰고, 기억된 매핑이 살아 있으면 그대로
 * 쓴다. **위치 규칙(`classes[i]`)은 쓰지 않는다** — 클래스 정렬이 바뀌면 배치
 * 전체가 조용히 오라벨된다.
 */
export function defaultLabelMapping(
  values: readonly LabelValueCount[],
  remembered: LabelMapping | undefined,
  classes: readonly {id: string}[]
): LabelMapping {
  const known = new Set(classes.map(cls => cls.id));
  const out: LabelMapping = {};
  for (const {value} of values) {
    const memory = remembered?.[value];
    out[value] = typeof memory === 'string' && known.has(memory) ? memory : null;
  }
  return out;
}

/** 값이 `value` 인 점만 1 인 멤버십 마스크. */
export function maskFor(values: ArrayLike<number>, value: number): Uint8Array {
  const mask = new Uint8Array(values.length);
  for (let i = 0; i < values.length; i += 1) {
    if (values[i] === value) {
      mask[i] = 1;
    }
  }
  return mask;
}

/** 값마다 클래스 하나인 시맨틱 항목. 매핑이 `null` 인 값은 항목을 만들지 않는다. */
export function semanticItems(
  values: ArrayLike<number>,
  mapping: LabelMapping
): ReplaceAnnotationsItem[] {
  const items: ReplaceAnnotationsItem[] = [];
  for (const {value} of histogramLabels(values)) {
    const classId = mapping[value];
    if (!classId) {
      continue;
    }
    items.push({
      classId,
      geometryType: 'point_segmentation',
      geometry: {rle: maskToRle(maskFor(values, value)), count: values.length},
    });
  }
  return items;
}

export interface InstanceItemsResult {
  items: ReplaceAnnotationsItem[];
  /** 인스턴스 id 상한을 넘겨 버린 값의 개수. */
  dropped: number;
}

/**
 * 값 하나 = 인스턴스 하나, 클래스는 전부 같은 것(D8). 기본은 값 ≥ 1 만 인스턴스
 * 이고 `0`·음수는 미분류로 건너뛴다. `includeZero` 면 전체를 `+1` 시프트한다
 * (D9) — 캔버스가 `instanceId === 0` 을 "인스턴스 없음" 으로 읽기 때문이다.
 */
export function instanceItems(
  values: ArrayLike<number>,
  classId: string,
  options: {includeZero?: boolean} = {}
): InstanceItemsResult {
  const shift = options.includeZero ? 1 : 0;
  const items: ReplaceAnnotationsItem[] = [];
  let dropped = 0;
  for (const {value} of histogramLabels(values)) {
    if (value < 0 || (value === 0 && !options.includeZero)) {
      continue;
    }
    const instanceId = value + shift;
    if (instanceId <= 0 || instanceId > MAX_INSTANCE_ID) {
      dropped += 1;
      continue;
    }
    items.push({
      classId,
      geometryType: 'point_segmentation',
      geometry: {
        rle: maskToRle(maskFor(values, value)),
        count: values.length,
        instanceId,
      },
    });
  }
  return {items, dropped};
}
