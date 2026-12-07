/**
 * 데모 앱의 host(docs/guides/host-port.md). 메모리 스토어를 `useSyncExternalStore` 로 읽는다. 모듈 상수다.
 * 선택 묶음(이슈 · 태그 · 작업 상태 · 썸네일)은 주지 않는다(데모는 서버가 필요한 기능을 감춘다).
 */
import {useCallback, useMemo, useSyncExternalStore} from 'react';

import type {
  AnnotationRow,
  ClassInput,
  ClassRow,
  Dimension,
  Editor3DHost,
  Guide,
  HostQuery,
  KeypointPreset,
  OctreeUploadStage,
  ReplaceAnnotationsItem,
  ReplaceDimensionsItem,
  ReplaceGuidesItem,
} from '@cvprun/labeling-3d';

import {
  classGeometryUsage,
  createClass,
  deleteOctree,
  deleteTexture,
  LOCAL_USER_ID,
  replaceAnnotations,
  replaceDimensions,
  replaceGuides,
  setOctree,
  setTexture,
  updateClass,
  updateSample,
  type ClassError,
} from '~/host/actions';
import {useAsyncMutation, useMemoryMutation} from '~/host/mutation';
import {buildOctree} from '~/host/octree';
import {demoStore, type DemoState, type Store} from '~/host/store';
import {i18n} from '~/i18n';
import {BUILT_IN_PRESETS} from '~/presets';

const EMPTY_ROWS: readonly AnnotationRow[] = [];
const EMPTY_DIMENSIONS: readonly Dimension[] = [];
const EMPTY_GUIDES: readonly Guide[] = [];
const WRITABLE = {writable: true, lockReason: null} as const;
const PRESETS: HostQuery<KeypointPreset[]> = {
  data: BUILT_IN_PRESETS as KeypointPreset[],
  isLoading: false,
};

/** 클래스 갈래를 편집기가 토스트로 띄울 오류로 바꾼다. */
function classError(error: ClassError): Error {
  return new Error(i18n.t(`classes.error.${error}`));
}

function noPrefetch() {}
function noRefresh() {
  return Promise.resolve();
}

function missing(what: string, sampleId: string) {
  return Promise.reject(new Error(`${what}이 없습니다: ${sampleId}`));
}

/** `store` 를 읽는 host 를 만든다. 앱은 `DEMO_HOST`, 시험은 따로 만든 스토어로 부른다. */
export function createDemoHost(store: Store<DemoState>): Editor3DHost {
  function useDemo<T>(select: (state: DemoState) => T): T {
    return useSyncExternalStore(store.subscribe, () => select(store.getState()));
  }
  const fetchAnnotations = (sampleId: string) =>
    Promise.resolve(store.getState().annotations[sampleId] ?? []);
  const create = (vars: ClassInput & {datasetId: string; name: string}): ClassRow => {
    const result = createClass(store, vars);
    if (typeof result === 'string') throw classError(result);
    return result;
  };
  const putDimensions = ({
    sampleId,
    items,
  }: {
    sampleId: string;
    items: ReplaceDimensionsItem[];
  }) => replaceDimensions(store, sampleId, items);
  const putGuides = ({
    sampleId,
    items,
  }: {
    sampleId: string;
    items: ReplaceGuidesItem[];
  }) => replaceGuides(store, sampleId, items);
  const attachTexture = ({file, sampleId}: {file: File; sampleId?: string}) => {
    // 데모는 열린 샘플에만 붙인다(labeling 처럼 파일 이름으로 샘플을 찾지 않는다).
    if (!sampleId) throw new Error(i18n.t('texture.noSample'));
    setTexture(store, sampleId, file);
  };
  const detachTexture = ({sampleId}: {sampleId: string}) => {
    deleteTexture(store, sampleId);
  };
  const attachOctree = async (vars: {
    sampleId: string;
    file: Blob;
    fileName?: string;
    onProgress?: (stage: OctreeUploadStage, fraction: number) => void;
    signal?: AbortSignal;
  }) => {
    const {blob, info} = await buildOctree(
      vars.file,
      vars.fileName ?? 'cloud.las',
      vars.onProgress,
      vars.signal
    );
    setOctree(store, vars.sampleId, blob, info);
  };
  const detachOctree = ({sampleId}: {sampleId: string}) => {
    deleteOctree(store, sampleId);
  };

  return {
    useSample(sampleId) {
      const sample = useDemo(s => s.samples.find(x => x.id === sampleId));
      return {data: sample, isLoading: false};
    },
    useSiblingSamples() {
      return {data: useDemo(s => s.samples), isLoading: false};
    },
    useAnnotations(sampleId) {
      const rows = useDemo(s => (sampleId ? s.annotations[sampleId] : undefined));
      return {data: (rows ?? EMPTY_ROWS) as AnnotationRow[], isLoading: false};
    },
    useReplaceAnnotations() {
      const replace = useCallback(
        ({sampleId, items}: {sampleId: string; items: ReplaceAnnotationsItem[]}) =>
          replaceAnnotations(store, sampleId, items),
        []
      );
      return useMemoryMutation(replace);
    },
    useUpdateSample(sampleId) {
      const update = useCallback(
        (input: {name?: string; metadata?: Record<string, unknown>}) => {
          if (sampleId) updateSample(store, sampleId, input);
        },
        [sampleId]
      );
      return useMemoryMutation(update);
    },
    useWritable() {
      return WRITABLE;
    },
    useCurrentUserId() {
      return LOCAL_USER_ID;
    },
    useClasses() {
      return {data: useDemo(s => s.classes), isLoading: false};
    },
    useCreateClass() {
      return useMemoryMutation(create);
    },
    useUpdateClass(classId) {
      const update = useCallback(
        (input: ClassInput) => {
          if (!classId) return;
          const error = updateClass(store, classId, input);
          if (error) throw classError(error);
        },
        [classId]
      );
      return useMemoryMutation(update);
    },
    useClassGeometryUsage(_datasetId, classId) {
      const annotations = useDemo(s => s.annotations);
      return useMemo(
        () => ({
          data: classId ? classGeometryUsage(annotations, classId) : {},
          isLoading: false,
        }),
        [annotations, classId]
      );
    },
    useKeypointPresets() {
      return PRESETS;
    },
    useSampleDimensions(sampleId) {
      const rows = useDemo(s => (sampleId ? s.dimensions[sampleId] : undefined));
      return {data: (rows ?? EMPTY_DIMENSIONS) as Dimension[], isLoading: false};
    },
    useReplaceSampleDimensions() {
      return useMemoryMutation(putDimensions);
    },
    useSampleGuides(sampleId) {
      const rows = useDemo(s => (sampleId ? s.guides[sampleId] : undefined));
      return {data: (rows ?? EMPTY_GUIDES) as Guide[], isLoading: false};
    },
    useReplaceSampleGuides() {
      return useMemoryMutation(putGuides);
    },
    useUploadSampleTexture() {
      return useMemoryMutation(attachTexture);
    },
    useDeleteSampleTexture() {
      return useMemoryMutation(detachTexture);
    },
    useUploadSampleOctree() {
      return useAsyncMutation(attachOctree);
    },
    useDeleteSampleOctree() {
      return useMemoryMutation(detachOctree);
    },
    useSampleThumbnailUrl() {
      // 3D 썸네일은 서버가 그린다. 데모는 썸네일이 없다.
      return null;
    },
    useFetchAnnotations() {
      return fetchAnnotations;
    },
    usePrefetchNeighbor() {
      return noPrefetch;
    },
    useRefreshAnnotations() {
      return noRefresh;
    },
    getSampleContent(_datasetId, sampleId) {
      const file = store.getState().files[sampleId];
      return file ? Promise.resolve(file) : missing('원본', sampleId);
    },
    sequence: {
      getSampleFrameContent(_datasetId, sampleId, frameIndex) {
        const read = store.getState().frameSources[sampleId]?.[frameIndex];
        return read ? read() : missing(`프레임 ${frameIndex}`, sampleId);
      },
    },
    getSampleTexture(_datasetId, sampleId) {
      const file = store.getState().textures[sampleId];
      return file ? Promise.resolve(file) : missing('텍스처', sampleId);
    },
    octreeUrl(_datasetId, sampleId) {
      // 편집기가 이 `blob:` 주소에 Range 요청을 한다(브라우저가 206 으로 답한다).
      return store.getState().octrees[sampleId]?.url ?? '';
    },
    saveErrorKind() {
      return 'failed';
    },
    errorText(error) {
      return error instanceof Error ? error.message : String(error);
    },
  };
}

export const DEMO_HOST = createDemoHost(demoStore);
