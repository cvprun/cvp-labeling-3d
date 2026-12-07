/**
 * 데모 앱의 메모리 스토어(docs/guides/demo-app.md). 서버 · 저장소가 없다. 새로 고치면 사라진다. 상태는
 * 바꿀 때마다 새 객체로 갈아 끼운다(`useSyncExternalStore` 가 참조로 바뀜을 안다).
 */
import type {
  AnnotationRow,
  ClassRow,
  Dimension,
  Guide,
  Sample,
} from '@cvprun/labeling-3d';

export interface Store<S> {
  getState(): S;
  setState(update: (state: S) => S): void;
  subscribe(listener: () => void): () => void;
}

export function createStore<S>(initial: S): Store<S> {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    setState(update) {
      const next = update(state);
      if (next === state) return;
      state = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** 데모의 데이터셋 id. 데이터셋은 하나뿐이다. */
export const DATASET_ID = 'local';

export interface DemoState {
  /** 놓은 순서. 이전 · 다음 샘플 이동이 이 순서를 따른다. */
  samples: Sample[];
  /** 샘플 id → 놓은 원본. 편집기가 `getSampleContent` 로 받는다. 시퀀스는 zip 이거나 없다(폴더). */
  files: Record<string, File>;
  /**
   * 시퀀스 샘플 id → 프레임마다 원본을 읽는 함수(`metadata.frames` 와 같은 순서). 편집기가
   * `sequence.getSampleFrameContent` 로 받는다. zip 의 항목은 읽을 때 푼다.
   */
  frameSources: Record<string, ReadonlyArray<() => Promise<Blob>>>;
  classes: ClassRow[];
  /** 샘플 id → 어노테이션 행. */
  annotations: Record<string, AnnotationRow[]>;
  /** 샘플 id → 치수선 행. 어노테이션과 따로 저장하고 CVP 의 `x_labeling_3d` 로 내보낸다. */
  dimensions: Record<string, Dimension[]>;
  /** 샘플 id → 가이드 행. 치수선과 같다. */
  guides: Record<string, Guide[]>;
  /** 샘플 id → 올린 텍스처 이미지. 샘플의 `metadata.texture` 가 가리킨다. 내보내지 않는다. */
  textures: Record<string, File>;
  /**
   * 샘플 id → 브라우저에서 만든 옥트리(CVPO)와 그 `blob:` 주소. 샘플의 `metadata.octree` 가 가리키고 편집기는
   * 이 주소에 Range 요청을 한다. 내보내지 않는다.
   */
  octrees: Record<string, {blob: Blob; url: string}>;
  /** 편집기로 연 샘플. 없으면 샘플 목록을 보인다. */
  openSampleId: string | null;
  /** 마지막 내보내기 뒤에 저장한 것이 있는가. 참이면 떠날 때 묻는다. */
  dirtySinceExport: boolean;
  /**
   * 바깥(CVP 파일)에서 어노테이션을 넣을 때마다 오른다. 편집기는 샘플을 열 때 한 번만 어노테이션을 읽으므로
   * 앱이 이 값을 편집기의 `key` 에 넣어 다시 그린다.
   */
  loadRevision: number;
}

export const EMPTY_STATE: DemoState = {
  samples: [],
  files: {},
  frameSources: {},
  classes: [],
  annotations: {},
  dimensions: {},
  guides: {},
  textures: {},
  octrees: {},
  openSampleId: null,
  dirtySinceExport: false,
  loadRevision: 0,
};

/** 앱이 쓰는 하나뿐인 스토어. 시험은 `createStore` 로 따로 만든다. */
export const demoStore = createStore<DemoState>(EMPTY_STATE);
