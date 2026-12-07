/**
 * 스토어를 바꾸는 동작. 모두 `(store, …) => 결과` 꼴의 함수라 시험이 스토어를 따로 만들어 부른다.
 */
import type {
  AnnotationRow,
  ClassInput,
  ClassRow,
  Dimension,
  Guide,
  ReplaceAnnotationsItem,
  ReplaceDimensionsItem,
  ReplaceGuidesItem,
  Sample,
} from '@cvprun/labeling-3d';

import type {ParsedCvp} from '~/cvp/parse';
import {DATASET_ID, EMPTY_STATE, type DemoState, type Store} from '~/host/store';
import {pointCloudMimeOf} from '~/intake/pointcloud';

type DemoStore = Store<DemoState>;

/** 데모의 사용자 id. 행의 `created_by` 에 쓴다. */
export const LOCAL_USER_ID = 'local';

function newId(): string {
  return crypto.randomUUID();
}

/** 지금 시각(ISO). `updated_at` 이 늘 앞으로 가도록 같은 밀리초면 1 ms 를 더한다. */
let lastStamp = 0;
function stamp(): string {
  lastStamp = Math.max(Date.now(), lastStamp + 1);
  return new Date(lastStamp).toISOString();
}

export interface AddResult {
  added: number;
  /** 같은 이름의 샘플이 이미 있어 건너뛴 파일. */
  duplicates: string[];
}

/**
 * 포인트 클라우드 파일을 샘플로 더한다. 같은 이름은 건너뛴다. 샘플 행은 labeling 의 업로드가 만드는 행과 같은
 * 칸을 채운다(포인트 클라우드는 폭 · 높이 · 길이가 없고 `metadata` 는 빈 객체).
 */
export function addPointClouds(store: DemoStore, files: readonly File[]): AddResult {
  const result: AddResult = {added: 0, duplicates: []};
  store.setState(state => {
    const names = new Set(state.samples.map(s => s.name.toLowerCase()));
    const samples = [...state.samples];
    const stored = {...state.files};
    for (const file of files) {
      const key = file.name.toLowerCase();
      if (names.has(key)) {
        result.duplicates.push(file.name);
        continue;
      }
      names.add(key);
      const id = newId();
      const now = stamp();
      samples.push({
        id,
        dataset_id: DATASET_ID,
        name: file.name,
        sample_type: 'point_cloud',
        storage_key: file.name,
        mime_type: pointCloudMimeOf(file),
        file_size: file.size,
        width: null,
        height: null,
        duration: null,
        frame_count: null,
        metadata: {},
        status: 'unlabeled',
        created_by: LOCAL_USER_ID,
        created_at: now,
        updated_at: now,
      });
      stored[id] = file;
      result.added++;
    }
    if (result.added === 0) return state;
    return {...state, samples, files: stored};
  });
  return result;
}

/** 시퀀스 한 개: 프레임 파일 여럿을 샘플 하나로 넣는다(docs/guides/host-port.md "시퀀스"). */
export interface SequenceInput {
  /** 샘플 이름(zip 이름 또는 폴더 이름). */
  name: string;
  mimeType: string;
  fileSize: number;
  /** 프레임 순서대로. `name` 의 확장자로 형식을 가린다. */
  frames: ReadonlyArray<{name: string; read: () => Promise<Blob>}>;
  /** zip 이면 그 원본. 폴더는 없다. */
  source?: File;
}

/** 데모의 시퀀스 재생 속도. 라이다는 대개 10 Hz 다. */
export const DEMO_SEQUENCE_FPS = 10;

/** 시퀀스를 샘플로 더한다. 같은 이름은 낱개 파일처럼 건너뛴다. */
export function addSequences(
  store: DemoStore,
  sequences: readonly SequenceInput[]
): AddResult {
  const result: AddResult = {added: 0, duplicates: []};
  store.setState(state => {
    const names = new Set(state.samples.map(s => s.name.toLowerCase()));
    const samples = [...state.samples];
    const stored = {...state.files};
    const frameSources = {...state.frameSources};
    for (const sequence of sequences) {
      const key = sequence.name.toLowerCase();
      if (names.has(key)) {
        result.duplicates.push(sequence.name);
        continue;
      }
      names.add(key);
      const id = newId();
      const now = stamp();
      samples.push({
        id,
        dataset_id: DATASET_ID,
        name: sequence.name,
        sample_type: 'point_cloud',
        storage_key: sequence.name,
        mime_type: sequence.mimeType,
        file_size: sequence.fileSize,
        width: null,
        height: null,
        duration: null,
        frame_count: sequence.frames.length,
        metadata: {
          fps: DEMO_SEQUENCE_FPS,
          frames: sequence.frames.map(frame => ({name: frame.name})),
        },
        status: 'unlabeled',
        created_by: LOCAL_USER_ID,
        created_at: now,
        updated_at: now,
      });
      if (sequence.source) stored[id] = sequence.source;
      frameSources[id] = sequence.frames.map(frame => frame.read);
      result.added++;
    }
    if (result.added === 0) return state;
    return {...state, samples, files: stored, frameSources};
  });
  return result;
}

export function openSample(store: DemoStore, sampleId: string) {
  store.setState(state =>
    state.openSampleId === sampleId || !state.samples.some(s => s.id === sampleId)
      ? state
      : {...state, openSampleId: sampleId}
  );
}

/** 편집기를 닫고 샘플 목록으로 간다. */
export function closeSample(store: DemoStore) {
  store.setState(state =>
    state.openSampleId === null ? state : {...state, openSampleId: null}
  );
}

function rowFromItem(
  sampleId: string,
  item: ReplaceAnnotationsItem,
  index: number,
  now: string
): AnnotationRow {
  return {
    id: newId(),
    sample_id: sampleId,
    class_id: item.classId,
    geometry_type: item.geometryType,
    geometry: item.geometry,
    frame_index: item.frameIndex ?? null,
    track_id: item.trackId ?? null,
    is_locked: item.isLocked ?? false,
    is_hidden: item.isHidden ?? false,
    sort_order: index,
    created_by: LOCAL_USER_ID,
    created_at: now,
    updated_at: now,
  };
}

/** 샘플의 어노테이션을 통째로 바꾸고 `updated_at` 을 올린다(편집기의 저장). */
export function replaceAnnotations(
  store: DemoStore,
  sampleId: string,
  items: readonly ReplaceAnnotationsItem[]
): AnnotationRow[] {
  if (!store.getState().samples.some(s => s.id === sampleId)) {
    throw new Error(`없는 샘플: ${sampleId}`);
  }
  const now = stamp();
  const rows = items.map((item, i) => rowFromItem(sampleId, item, i, now));
  store.setState(state => ({
    ...state,
    annotations: {...state.annotations, [sampleId]: rows},
    samples: state.samples.map(s => (s.id === sampleId ? {...s, updated_at: now} : s)),
    dirtySinceExport: true,
  }));
  return rows;
}

function sampleExists(store: DemoStore, sampleId: string) {
  if (!store.getState().samples.some(s => s.id === sampleId)) {
    throw new Error(`없는 샘플: ${sampleId}`);
  }
}

/** 치수선 · 가이드 행(같은 꼴). */
interface SideRow {
  id: string;
  sample_id: string;
  label: string | null;
  frame_index: number | null;
  is_hidden: boolean;
  is_locked: boolean;
  sort_order: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

function sideRow(
  sampleId: string,
  item: {
    label?: string | null;
    frame_index?: number | null;
    is_hidden?: boolean;
    is_locked?: boolean;
  },
  index: number,
  now: string
): SideRow {
  return {
    id: newId(),
    sample_id: sampleId,
    label: item.label ?? null,
    frame_index: item.frame_index ?? null,
    is_hidden: item.is_hidden ?? false,
    is_locked: item.is_locked ?? false,
    sort_order: index,
    created_by: LOCAL_USER_ID,
    created_at: now,
    updated_at: now,
  };
}

export function dimensionRows(
  sampleId: string,
  items: readonly ReplaceDimensionsItem[],
  now: string = stamp()
): Dimension[] {
  return items.map((item, i) => ({
    ...sideRow(sampleId, item, i, now),
    kind: item.kind,
    geometry: item.geometry,
  }));
}

export function guideRows(
  sampleId: string,
  items: readonly ReplaceGuidesItem[],
  now: string = stamp()
): Guide[] {
  return items.map((item, i) => ({
    ...sideRow(sampleId, item, i, now),
    kind: item.kind,
    geometry: item.geometry,
  }));
}

/** 샘플의 치수선을 통째로 바꾼다(편집기의 저장). 데모는 사용자가 하나라 `expectedUpdatedAt` 을 보지 않는다. */
export function replaceDimensions(
  store: DemoStore,
  sampleId: string,
  items: readonly ReplaceDimensionsItem[]
): Dimension[] {
  sampleExists(store, sampleId);
  const rows = dimensionRows(sampleId, items);
  store.setState(state => ({
    ...state,
    dimensions: {...state.dimensions, [sampleId]: rows},
    dirtySinceExport: true,
  }));
  return rows;
}

/** 샘플의 가이드를 통째로 바꾼다. */
export function replaceGuides(
  store: DemoStore,
  sampleId: string,
  items: readonly ReplaceGuidesItem[]
): Guide[] {
  sampleExists(store, sampleId);
  const rows = guideRows(sampleId, items);
  store.setState(state => ({
    ...state,
    guides: {...state.guides, [sampleId]: rows},
    dirtySinceExport: true,
  }));
  return rows;
}

/** 샘플 행 하나를 바꾸고 `updated_at` 을 올린다. */
function patchSample(
  store: DemoStore,
  sampleId: string,
  patch: (sample: Sample) => Partial<Sample>,
  extra: (state: DemoState) => Partial<DemoState> = () => ({})
): Sample {
  sampleExists(store, sampleId);
  const now = stamp();
  let updated: Sample | undefined;
  store.setState(state => ({
    ...state,
    ...extra(state),
    samples: state.samples.map(s => {
      if (s.id !== sampleId) return s;
      updated = {...s, ...patch(s), updated_at: now};
      return updated;
    }),
  }));
  return updated as Sample;
}

/** 편집기의 샘플 고치기(이름 · 메타데이터). 텍스처 정합을 저장할 때 쓴다. */
export function updateSample(
  store: DemoStore,
  sampleId: string,
  input: {name?: string; metadata?: Record<string, unknown>}
): Sample {
  return patchSample(store, sampleId, () => ({
    ...(input.name !== undefined ? {name: input.name} : {}),
    ...(input.metadata !== undefined ? {metadata: input.metadata} : {}),
  }));
}

function withoutKey<V>(record: Record<string, V>, key: string): Record<string, V> {
  const next = {...record};
  delete next[key];
  return next;
}

/**
 * 텍스처를 붙인다. 이전 텍스처(와 그 정합)를 바꾼다. 편집기는 `storage_key` 가 바뀌면 텍스처를 다시 읽으므로
 * 붙일 때마다 새 열쇠를 준다.
 */
export function setTexture(store: DemoStore, sampleId: string, file: File): Sample {
  return patchSample(
    store,
    sampleId,
    s => ({
      metadata: {
        ...s.metadata,
        texture: {
          name: file.name,
          storage_key: `texture/${sampleId}/${newId()}`,
          mime_type: file.type || 'application/octet-stream',
          file_size: file.size,
        },
      },
    }),
    state => ({textures: {...state.textures, [sampleId]: file}})
  );
}

export function deleteTexture(store: DemoStore, sampleId: string): Sample {
  return patchSample(
    store,
    sampleId,
    s => ({metadata: withoutKey(s.metadata, 'texture')}),
    state => ({textures: withoutKey(state.textures, sampleId)})
  );
}

function revoke(url: string | undefined) {
  if (url && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
}

/** 옥트리 정보. labeling 이 업로드를 마칠 때 `metadata.octree` 에 적는 칸과 같다. */
export interface OctreeInfo {
  pointCount: number;
  nodeCount: number;
  span: number;
}

/** 브라우저에서 만든 옥트리를 붙인다. 편집기는 다음에 이 샘플을 열 때 옥트리로 흘려 받는다. */
export function setOctree(
  store: DemoStore,
  sampleId: string,
  blob: Blob,
  info: OctreeInfo
): Sample {
  const url = URL.createObjectURL(blob);
  revoke(store.getState().octrees[sampleId]?.url);
  return patchSample(
    store,
    sampleId,
    s => ({
      metadata: {
        ...s.metadata,
        octree: {
          storage_key: `octree/${sampleId}/${newId()}`,
          format: 'cvpo',
          point_count: info.pointCount,
          node_count: info.nodeCount,
          span: info.span,
          file_size: blob.size,
        },
      },
    }),
    state => ({octrees: {...state.octrees, [sampleId]: {blob, url}}})
  );
}

export function deleteOctree(store: DemoStore, sampleId: string): Sample {
  revoke(store.getState().octrees[sampleId]?.url);
  return patchSample(
    store,
    sampleId,
    s => ({metadata: withoutKey(s.metadata, 'octree')}),
    state => ({octrees: withoutKey(state.octrees, sampleId)})
  );
}

/** 클래스의 기본 색. CVP 에 색이 없을 때 차례로 쓴다. */
export const CLASS_COLORS = [
  '#e5484d',
  '#3e63dd',
  '#30a46c',
  '#f76b15',
  '#8e4ec6',
  '#12a594',
  '#d6409f',
  '#ffc53d',
] as const;

export type ClassError = 'emptyName' | 'duplicateName';

function nameTaken(classes: readonly ClassRow[], name: string, except?: string) {
  const key = name.trim().toLowerCase();
  return classes.some(c => c.id !== except && c.name.trim().toLowerCase() === key);
}

/** 다음 단축키(1 … 9). 다 쓰면 없다. */
function nextHotkey(classes: readonly ClassRow[]): string | null {
  for (let n = 1; n <= 9; n++) {
    if (!classes.some(c => c.hotkey === String(n))) return String(n);
  }
  return null;
}

/** 편집기의 클래스 만들기. 이름이 비었거나 겹치면 갈래를 돌려준다. */
export function createClass(
  store: DemoStore,
  input: ClassInput & {name: string}
): ClassRow | ClassError {
  const name = input.name.trim();
  if (!name) return 'emptyName';
  const state = store.getState();
  if (nameTaken(state.classes, name)) return 'duplicateName';
  const now = stamp();
  const cls: ClassRow = {
    id: newId(),
    dataset_id: DATASET_ID,
    name,
    color: input.color ?? CLASS_COLORS[state.classes.length % CLASS_COLORS.length],
    geometry_type: input.geometryType ?? 'any',
    hotkey: input.hotkey ?? null,
    settings: input.settings ?? {},
    sort_order:
      input.sortOrder ??
      state.classes.reduce((max, c) => Math.max(max, c.sort_order + 1), 0),
    created_at: now,
    updated_at: now,
  };
  store.setState(s => ({...s, classes: [...s.classes, cls], dirtySinceExport: true}));
  return cls;
}

/** 편집기의 클래스 고치기. 준 칸만 바꾼다. */
export function updateClass(
  store: DemoStore,
  classId: string,
  input: ClassInput
): ClassError | null {
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) return 'emptyName';
    if (nameTaken(store.getState().classes, name, classId)) return 'duplicateName';
  }
  const now = stamp();
  store.setState(s => ({
    ...s,
    classes: s.classes.map(c =>
      c.id === classId
        ? {
            ...c,
            ...(input.name !== undefined ? {name: input.name.trim()} : {}),
            ...(input.color !== undefined ? {color: input.color} : {}),
            ...(input.geometryType !== undefined
              ? {geometry_type: input.geometryType}
              : {}),
            ...(input.hotkey !== undefined ? {hotkey: input.hotkey} : {}),
            ...(input.settings !== undefined ? {settings: input.settings} : {}),
            ...(input.sortOrder !== undefined ? {sort_order: input.sortOrder} : {}),
            updated_at: now,
          }
        : c
    ),
    dirtySinceExport: true,
  }));
  return null;
}

/** 클래스를 쓰는 어노테이션 수를 지오메트리별로 센다. */
export function classGeometryUsage(
  annotations: DemoState['annotations'],
  classId: string
): Partial<Record<string, number>> {
  const usage: Partial<Record<string, number>> = {};
  for (const rows of Object.values(annotations)) {
    for (const row of rows) {
      if (row.class_id === classId) {
        usage[row.geometry_type] = (usage[row.geometry_type] ?? 0) + 1;
      }
    }
  }
  return usage;
}

export function markExported(store: DemoStore) {
  store.setState(s => (s.dirtySinceExport ? {...s, dirtySinceExport: false} : s));
}

/** 모두 지운다. 옥트리의 `blob:` 주소를 돌려준다. */
export function clearAll(store: DemoStore) {
  store.setState(state => {
    for (const {url} of Object.values(state.octrees)) revoke(url);
    return {...EMPTY_STATE, loadRevision: state.loadRevision + 1};
  });
}

export interface ApplyCvpResult {
  /** 어노테이션을 넣은 샘플 수. */
  samples: number;
  /** 넣은 어노테이션 수. */
  annotations: number;
  /** 넣은 치수선 · 가이드 수(`x_labeling_3d`). */
  extras: number;
  /** 새로 만든 클래스 수. */
  classes: number;
  /** 같은 이름의 샘플이 없어 넣지 못한 어노테이션 수. */
  unmatched: number;
  /** 읽지 못한 줄 수. */
  invalid: number;
}

/**
 * CVP 파일의 어노테이션 · 치수선 · 가이드를 이름이 같은 샘플에 넣는다(그 샘플의 것을 바꾼다). 클래스는 이름으로 맞추고
 * 없으면 힌트(색 · 도형 · 설정 · 단축키)로 만든다. 힌트에 도형이 없으면 첫 어노테이션의 도형을 쓴다.
 */
export function applyCvp(store: DemoStore, parsed: ParsedCvp): ApplyCvpResult {
  const result: ApplyCvpResult = {
    samples: 0,
    annotations: 0,
    extras: 0,
    classes: 0,
    unmatched: 0,
    invalid: parsed.diagnostics.filter(d => d.code === 'badItem').length,
  };
  store.setState(state => {
    const classes = [...state.classes];
    const classByName = new Map(classes.map(c => [c.name.trim().toLowerCase(), c]));
    const sampleByName = new Map(state.samples.map(s => [s.name.toLowerCase(), s]));
    const annotations = {...state.annotations};
    const dimensions = {...state.dimensions};
    const guides = {...state.guides};
    const touched = new Set<string>();
    const now = stamp();

    const classFor = (name: string, geometryType: string): ClassRow => {
      const key = name.trim().toLowerCase();
      const found = classByName.get(key);
      if (found) return found;
      const hint = parsed.classHints[name] ?? {};
      const hotkey =
        hint.hotkey === null
          ? null
          : hint.hotkey && !classes.some(c => c.hotkey === hint.hotkey)
            ? hint.hotkey
            : nextHotkey(classes);
      const cls: ClassRow = {
        id: newId(),
        dataset_id: DATASET_ID,
        name: name.trim(),
        color: hint.color ?? CLASS_COLORS[classes.length % CLASS_COLORS.length],
        geometry_type: hint.geometry_type ?? geometryType,
        hotkey,
        settings: hint.settings ?? {},
        sort_order: classes.length,
        created_at: now,
        updated_at: now,
      };
      classes.push(cls);
      classByName.set(key, cls);
      result.classes++;
      return cls;
    };

    for (const entry of parsed.samples) {
      const sample: Sample | undefined = sampleByName.get(entry.name.toLowerCase());
      if (!sample) {
        result.unmatched += entry.items.length;
        continue;
      }
      annotations[sample.id] = entry.items.map((item, i) => ({
        id: newId(),
        sample_id: sample.id,
        class_id: classFor(item.class_name, item.geometry_type).id,
        geometry_type: item.geometry_type,
        geometry: item.geometry,
        frame_index: item.frame_index,
        track_id: item.track_id,
        is_locked: item.is_locked,
        is_hidden: item.is_hidden,
        sort_order: i,
        created_by: LOCAL_USER_ID,
        created_at: now,
        updated_at: now,
      }));
      touched.add(sample.id);
      result.annotations += entry.items.length;
    }
    for (const [name, extra] of Object.entries(parsed.extras)) {
      const sample = sampleByName.get(name.toLowerCase());
      if (!sample) continue;
      dimensions[sample.id] = dimensionRows(sample.id, extra.dimensions, now);
      guides[sample.id] = guideRows(sample.id, extra.guides, now);
      result.extras += extra.dimensions.length + extra.guides.length;
      touched.add(sample.id);
    }
    result.samples = touched.size;
    if (touched.size === 0 && result.classes === 0) return state;
    return {
      ...state,
      classes,
      annotations,
      dimensions,
      guides,
      samples: state.samples.map(s =>
        touched.has(s.id) ? {...s, updated_at: now} : s
      ),
      loadRevision: state.loadRevision + 1,
    };
  });
  return result;
}
