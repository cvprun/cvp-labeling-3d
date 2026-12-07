import {act, screen, waitFor, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {beforeEach, describe, expect, it, vi} from 'vitest';

import type {Editor3DHost} from '@/host/host';
import {createFakeHost, renderWithHost} from '@/host/testing';
import Editor3D from '@/Editor3D';
import {useAnnotationEditor} from '@/store/annotation-editor';
import type {ReplaceAnnotationsItem} from '@/types/annotation';
import type {
  AnnotationRow,
  ClassDef,
  CuboidGeometry,
  Issue,
  Sample,
  SampleTag,
  TagMeta,
} from '@/types/dataset';

global.URL.createObjectURL = vi.fn(() => 'blob:mock');
global.URL.revokeObjectURL = vi.fn();

vi.mock('@/i18n/useEditorI18n', () => ({
  useEditorI18n: () => ({
    t: (key: string) => key,
    i18n: {language: 'en'},
    changeLanguage: vi.fn(),
    getCurrentLanguage: () => 'en',
  }),
}));

// 캔버스(three.js)는 jsdom 에서 그릴 수 없다. 대역은 편집기가 ref 로 부르는 손잡이만 주고,
// 세그멘테이션은 시험이 정한 값을 돌려준다. 시험이 정하지 않은 손잡이는 아무것도 하지 않는다.
const canvas = vi.hoisted(() => ({
  segments: [] as Array<{classId: string; geometry: unknown}>,
  // 캔버스가 지금 세운 점 객체에서 분할이 바뀌었다고 답하는가(시퀀스의 저장이 묻는다).
  changed: false,
  // 캔버스가 마지막으로 받은 props. 시험이 캔버스의 알림을 대신 보낼 때 쓴다.
  props: {} as {onLodShownPointsChange?: (count: number | null) => void},
}));
vi.mock('@/components/PointCloudCanvas', async () => {
  const {forwardRef, useImperativeHandle} = await import('react');
  const handle = new Proxy(
    {
      exportSegmentation: () => canvas.segments,
      segmentationChanged: () => canvas.changed,
      undoSegmentation: () => false,
      redoSegmentation: () => false,
      cancelPendingShape: () => false,
    } as Record<string, unknown>,
    {get: (target, key: string) => target[key] ?? (() => undefined)}
  );
  const PointCloudCanvas = forwardRef(function PointCloudCanvas(props, ref) {
    canvas.props = props;
    useImperativeHandle(ref, () => handle);
    return <div data-testid="point-cloud-canvas" />;
  });
  return {default: PointCloudCanvas};
});

// 시퀀스의 프레임은 파서 워커가 푼다. jsdom 에서는 시험이 정한 점 수의 빈 클라우드를 돌려준다.
const parser = vi.hoisted(() => ({
  parse: (_buffer: ArrayBuffer, name: string) => {
    const count = Number(/(\d+)/.exec(name)?.[1] ?? 1) + 1;
    return Promise.resolve({
      positions: new Float32Array(count * 3),
      colors: null,
      count,
    });
  },
}));
vi.mock('@/lib/point-cloud-worker-proxy', () => ({
  parsePointCloudOffThread: (buffer: ArrayBuffer, name: string) =>
    parser.parse(buffer, name),
}));

const SAMPLE = {
  id: 'sample-1',
  dataset_id: 'dataset-1',
  name: 'scan.ply',
  sample_type: 'point_cloud',
  metadata: {},
} as Sample;
// 옥트리(CVPO)가 있는 샘플은 스트리밍으로 열린다(보기 전용).
const STREAMING_SAMPLE = {
  ...SAMPLE,
  metadata: {octree: {storage_key: 'octree-key', format: 'cvpo'}},
} as Sample;
// 가짜 host 의 데이터는 렌더마다 같은 객체여야 한다(새 배열이면 그 값에 걸린 effect 가 되풀이된다).
const SAMPLE_QUERY = {data: SAMPLE, isLoading: false};
const STREAMING_SAMPLE_QUERY = {data: STREAMING_SAMPLE, isLoading: false};
// jsdom 의 Blob 에 기대지 않고 원본 내려받기를 흉내 낸다.
const CONTENT = {arrayBuffer: () => Promise.resolve(new ArrayBuffer(8))} as Blob;

const h = {
  classes: {data: [] as ClassDef[], isLoading: false},
  writable: {writable: true, lockReason: null} as ReturnType<
    Editor3DHost['useWritable']
  >,
  openSample: vi.fn(),
  back: vi.fn(),
  openPresets: vi.fn(),
};

function makeHost(over: Partial<Editor3DHost> = {}) {
  return createFakeHost({
    useSample: () => SAMPLE_QUERY,
    useClasses: () => h.classes,
    useWritable: () => h.writable,
    getSampleContent: () => Promise.resolve(CONTENT),
    ...over,
  });
}

const HOST = makeHost();

function renderEditor(props: {datasetId?: string; host?: Editor3DHost} = {}) {
  return renderWithHost(
    <Editor3D
      sampleId="sample-1"
      datasetId={props.datasetId ?? 'dataset-1'}
      projectId="proj-1"
      onOpenSample={h.openSample}
      onBack={h.back}
      onOpenKeypointPresets={h.openPresets}
    />,
    props.host ?? HOST
  );
}

async function renderReady(host?: Editor3DHost) {
  renderEditor({host});
  await waitFor(() => expect(screen.getByTestId('annotate-root')).toBeInTheDocument());
}

function makeClass(over: Partial<ClassDef> & Pick<ClassDef, 'id' | 'name'>): ClassDef {
  return {
    dataset_id: 'dataset-1',
    color: '#22c55e',
    geometry_type: 'classification',
    hotkey: null,
    settings: {},
    sort_order: 0,
    created_at: '',
    updated_at: '',
    ...over,
  };
}

function row(over: Partial<AnnotationRow>): AnnotationRow {
  return {
    id: 'row',
    sample_id: 'sample-1',
    class_id: 'class-1',
    geometry_type: 'classification',
    geometry: {},
    frame_index: null,
    track_id: null,
    is_locked: false,
    is_hidden: false,
    sort_order: 0,
    created_by: null,
    created_at: '',
    updated_at: '',
    ...over,
  };
}

function labelAnnotations() {
  return useAnnotationEditor
    .getState()
    .annotations.filter(a => a.geometryType === 'classification');
}

describe('Editor3D', () => {
  beforeEach(() => {
    h.classes = {data: [], isLoading: false};
    h.writable = {writable: true, lockReason: null};
    canvas.segments = [];
    canvas.changed = false;
    useAnnotationEditor.getState().resetEditor();
  });

  it('잠긴 데이터셋이면 편집기 위에 저장할 수 없다는 띠를 보인다', async () => {
    h.writable = {writable: false, lockReason: 'manual'};
    renderEditor();
    await waitFor(() => {
      expect(screen.getByTestId('editor-lock-banner')).toHaveTextContent(
        'datasetLock.editorLocked'
      );
    });
  });

  it('draws nothing for a sample of another dataset (the app redirects first)', () => {
    const {container} = renderEditor({datasetId: 'dataset-other'});
    expect(container).toBeEmptyDOMElement();
  });

  it('포인트 클라우드가 아닌 샘플에는 아무것도 그리지 않는다', () => {
    const image = {data: {...SAMPLE, sample_type: 'image'} as Sample, isLoading: false};
    const {container} = renderEditor({host: makeHost({useSample: () => image})});
    expect(container).toBeEmptyDOMElement();
  });

  it('저장하면 캔버스의 세그멘테이션을 point_segmentation 항목으로 함께 보낸다', async () => {
    const cuboid = row({
      id: 'row-cuboid',
      class_id: 'class-box',
      geometry_type: 'cuboid',
      geometry: {position: [1, 2, 3], dimensions: [4, 5, 6], rotation: [0, 0, 0.5]},
    });
    const rows = {data: [cuboid], isLoading: false};
    const segmentation = {rle: 'AQID', count: 10, instanceId: 1};
    canvas.segments = [{classId: 'class-seg', geometry: segmentation}];
    const replace = vi.fn((vars: {sampleId: string; items: ReplaceAnnotationsItem[]}) =>
      Promise.resolve(vars.items.map((_, i) => row({id: `saved-${i}`})))
    );
    await renderReady(
      makeHost({
        useAnnotations: () => rows,
        useReplaceAnnotations: () => ({
          mutate: () => {},
          mutateAsync: replace,
          isPending: false,
        }),
      })
    );
    await waitFor(() =>
      expect(useAnnotationEditor.getState().annotations.map(a => a.id)).toEqual([
        'row-cuboid',
      ])
    );

    await userEvent.keyboard('{Control>}s{/Control}');

    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(replace.mock.calls[0][0]).toEqual({
      sampleId: 'sample-1',
      items: [
        expect.objectContaining({classId: 'class-box', geometryType: 'cuboid'}),
        {
          classId: 'class-seg',
          geometryType: 'point_segmentation',
          geometry: segmentation,
          isLocked: false,
          isHidden: false,
          frameIndex: null,
          trackId: null,
        },
      ],
    });
  });

  it('3D 가 그리지 않는 지오메트리의 행은 저장할 때 받은 그대로 돌려보낸다', async () => {
    const cuboid = row({
      id: 'row-cuboid',
      class_id: 'class-box',
      geometry_type: 'cuboid',
      geometry: {position: [1, 2, 3], dimensions: [4, 5, 6], rotation: [0, 0, 0.5]},
    });
    const rectangle = row({
      id: 'row-rect',
      class_id: 'class-rect',
      geometry_type: 'rectangle',
      geometry: {x: 1, y: 2, width: 3, height: 4},
      frame_index: 3,
      track_id: 'track-1',
      is_hidden: true,
    });
    const segmentation = {rle: 'AQID', count: 10};
    const segRow = row({
      id: 'row-seg',
      class_id: 'class-seg',
      geometry_type: 'point_segmentation',
      geometry: segmentation,
    });
    const rows = {data: [cuboid, rectangle, segRow], isLoading: false};
    // 세그멘테이션은 캔버스가 읽어 들인 점 라벨에서 다시 모은다.
    canvas.segments = [{classId: 'class-seg', geometry: segmentation}];
    // 서버는 받은 항목을 그대로 행으로 돌려준다.
    const replace = vi.fn((vars: {sampleId: string; items: ReplaceAnnotationsItem[]}) =>
      Promise.resolve(
        vars.items.map((item, i) =>
          row({
            id: `saved-${i}`,
            class_id: item.classId,
            geometry_type: item.geometryType,
            geometry: item.geometry,
            frame_index: item.frameIndex ?? null,
            track_id: item.trackId ?? null,
            is_locked: item.isLocked ?? false,
            is_hidden: item.isHidden ?? false,
          })
        )
      )
    );
    await renderReady(
      makeHost({
        useAnnotations: () => rows,
        useReplaceAnnotations: () => ({
          mutate: () => {},
          mutateAsync: replace,
          isPending: false,
        }),
      })
    );
    // 스토어에는 3D 가 고치는 객체만 들어간다. 세그멘테이션은 캔버스가 맡는다.
    await waitFor(() =>
      expect(useAnnotationEditor.getState().annotations.map(a => a.id)).toEqual([
        'row-cuboid',
      ])
    );

    const kept = {
      classId: 'class-rect',
      geometryType: 'rectangle',
      geometry: {x: 1, y: 2, width: 3, height: 4},
      frameIndex: 3,
      trackId: 'track-1',
      isLocked: false,
      isHidden: true,
    };
    await userEvent.keyboard('{Control>}s{/Control}');
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(replace.mock.calls[0][0].items).toEqual([
      expect.objectContaining({classId: 'class-box', geometryType: 'cuboid'}),
      expect.objectContaining({
        classId: 'class-seg',
        geometryType: 'point_segmentation',
      }),
      kept,
    ]);

    // 저장한 뒤에도 그 행을 잃지 않는다.
    await userEvent.keyboard('{Control>}s{/Control}');
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(2));
    expect(replace.mock.calls[1][0].items).toHaveLength(3);
    expect(replace.mock.calls[1][0].items[2]).toEqual(kept);
    expect(useAnnotationEditor.getState().annotations.map(a => a.geometryType)).toEqual(
      ['cuboid']
    );
  });

  describe('single cloud (pinned before sequences)', () => {
    const tracked = row({
      id: 'row-tracked',
      class_id: 'class-box',
      geometry_type: 'cuboid',
      geometry: {position: [1, 2, 3], dimensions: [4, 5, 6], rotation: [0, 0.5, 0]},
      frame_index: 7,
      track_id: 'track-1',
    });
    const point = row({
      id: 'row-point',
      class_id: 'class-point',
      geometry_type: 'point_3d',
      geometry: {x: 1, y: 2, z: 3},
      frame_index: 2,
      track_id: null,
      is_locked: true,
    });
    const TRACKED_ROWS = {data: [tracked, point], isLoading: false};

    it('opens the cloud from getSampleContent once and hands its bytes to the canvas', async () => {
      const content = vi.fn(() => Promise.resolve(CONTENT));
      await renderReady(makeHost({getSampleContent: content}));
      await waitFor(() =>
        expect((canvas.props as {data?: ArrayBuffer}).data).toBeInstanceOf(ArrayBuffer)
      );
      expect((canvas.props as {fileName?: string}).fileName).toBe('scan.ply');
      expect(content).toHaveBeenCalledTimes(1);
      expect(content.mock.calls[0]).toEqual(
        expect.arrayContaining(['dataset-1', 'sample-1'])
      );
    });

    it('draws every shape row whatever its frame and saves its frame and track back', async () => {
      const replace = vi.fn(
        (vars: {sampleId: string; items: ReplaceAnnotationsItem[]}) =>
          Promise.resolve(vars.items.map((_, i) => row({id: `saved-${i}`})))
      );
      await renderReady(
        makeHost({
          useAnnotations: () => TRACKED_ROWS,
          useReplaceAnnotations: () => ({
            mutate: () => {},
            mutateAsync: replace,
            isPending: false,
          }),
        })
      );
      await waitFor(() =>
        expect(
          (canvas.props as {annotations?: Array<{id: string}>}).annotations?.map(
            a => a.id
          )
        ).toEqual(['row-tracked', 'row-point'])
      );

      await userEvent.keyboard('{Control>}s{/Control}');
      await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
      expect(replace.mock.calls[0][0]).toEqual({
        sampleId: 'sample-1',
        items: [
          {
            classId: 'class-box',
            geometryType: 'cuboid',
            geometry: tracked.geometry,
            isLocked: false,
            isHidden: false,
            frameIndex: 7,
            trackId: 'track-1',
          },
          {
            classId: 'class-point',
            geometryType: 'point_3d',
            geometry: point.geometry,
            isLocked: true,
            isHidden: false,
            frameIndex: 2,
            trackId: null,
          },
        ],
      });
    });

    it('shows no timeline or frame badge', async () => {
      await renderReady();
      expect(
        screen.queryByRole('region', {name: 'annotate.timeline.title'})
      ).toBeNull();
      expect(screen.queryByTestId('sequence-badge')).toBeNull();
    });

    it('opens a sample with frames as a single cloud when the host gives no sequence bundle', async () => {
      const sequence = {
        data: {
          ...SAMPLE,
          frame_count: 2,
          metadata: {frames: [{name: 'a.ply'}, {name: 'b.ply'}]},
        } as Sample,
        isLoading: false,
      };
      const content = vi.fn(() => Promise.resolve(CONTENT));
      await renderReady(
        makeHost({
          useSample: () => sequence,
          getSampleContent: content,
          sequence: undefined,
        })
      );
      await waitFor(() =>
        expect((canvas.props as {data?: ArrayBuffer}).data).toBeInstanceOf(ArrayBuffer)
      );
      expect(content).toHaveBeenCalledTimes(1);
    });

    it.each([' ', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'n', 'N'])(
      'leaves the key %j alone',
      async key => {
        await renderReady(makeHost({useAnnotations: () => TRACKED_ROWS}));
        await waitFor(() =>
          expect(useAnnotationEditor.getState().annotations).toHaveLength(2)
        );
        act(() => useAnnotationEditor.getState().setSelection(['row-tracked']));
        const before = useAnnotationEditor.getState();
        const snapshot = {
          activeTool: before.activeTool,
          selectedIds: before.selectedIds,
          annotations: before.annotations,
        };
        let notPrevented = true;
        act(() => {
          notPrevented = window.dispatchEvent(
            new KeyboardEvent('keydown', {
              key,
              shiftKey: key === 'N',
              bubbles: true,
              cancelable: true,
            })
          );
        });
        expect(notPrevented).toBe(true);
        const after = useAnnotationEditor.getState();
        expect({
          activeTool: after.activeTool,
          selectedIds: after.selectedIds,
          annotations: after.annotations,
        }).toEqual(snapshot);
      }
    );
  });

  describe('sequence', () => {
    const SEQUENCE = {
      ...SAMPLE,
      name: 'drive.zip',
      frame_count: 3,
      metadata: {fps: 5, frames: [{name: '0.pcd'}, {name: '1.pcd'}, {name: '2.pcd'}]},
    } as Sample;
    const SEQUENCE_QUERY = {data: SEQUENCE, isLoading: false};
    type CanvasFrameProps = {
      data?: ArrayBuffer;
      sequenceFrame?: {key: string; index: number; cloud: {count: number}} | null;
    };
    const frameProps = () => canvas.props as CanvasFrameProps;

    // 세 프레임 모두 미리 읽었는지(재생이 기다리지 않게). 캔버스가 받은 프레임으로 본다.
    const sequenceFramesReady = () => frameProps().sequenceFrame?.index === 0;

    function sequenceHost(over: Partial<Editor3DHost> = {}) {
      const frameContent = vi.fn(() => Promise.resolve(CONTENT));
      const content = vi.fn(() => Promise.resolve(CONTENT));
      const host = makeHost({
        useSample: () => SEQUENCE_QUERY,
        getSampleContent: content,
        sequence: {getSampleFrameContent: frameContent},
        ...over,
      });
      return {host, frameContent, content};
    }

    it('hands the canvas frames from the bundle instead of the whole original', async () => {
      const {host, frameContent, content} = sequenceHost();
      await renderReady(host);
      await waitFor(() => expect(frameProps().sequenceFrame?.index).toBe(0));
      expect(frameProps().sequenceFrame).toMatchObject({
        key: expect.stringContaining('sample-1'),
        cloud: {count: 1},
      });
      expect(frameProps().data).toBeUndefined();
      expect(content).not.toHaveBeenCalled();
      expect(frameContent).toHaveBeenCalledWith(
        'dataset-1',
        'sample-1',
        0,
        expect.any(Function)
      );
      expect(useAnnotationEditor.getState()).toMatchObject({
        sampleType: 'sequence',
        totalFrames: 3,
        fps: 5,
      });

      // 다음 프레임으로 가면 캔버스가 그 프레임을 받는다(이미 미리 읽어 두었다).
      act(() => useAnnotationEditor.getState().setCurrentFrame(2));
      await waitFor(() => expect(frameProps().sequenceFrame?.index).toBe(2));
      expect(frameProps().sequenceFrame?.cloud.count).toBe(3);
    });

    it('keeps showing the last frame while the next one loads', async () => {
      const release = new Map<number, () => void>();
      const slow = vi.fn((_d: string, _s: string, index: number) =>
        index === 0
          ? Promise.resolve(CONTENT)
          : new Promise<Blob>(resolve => release.set(index, () => resolve(CONTENT)))
      );
      const {host} = sequenceHost({sequence: {getSampleFrameContent: slow}});
      await renderReady(host);
      await waitFor(() => expect(frameProps().sequenceFrame?.index).toBe(0));
      act(() => useAnnotationEditor.getState().setCurrentFrame(1));
      expect(frameProps().sequenceFrame?.index).toBe(0);
      await act(async () => release.get(1)?.());
      await waitFor(() => expect(frameProps().sequenceFrame?.index).toBe(1));
    });

    it('offers a retry when a frame cannot load', async () => {
      const failing = vi
        .fn()
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue(CONTENT);
      const {host} = sequenceHost({sequence: {getSampleFrameContent: failing}});
      renderEditor({host});
      const retry = await screen.findByRole('button', {name: 'annotate.mediaRetry'});
      expect(screen.getByText('annotate.sequence.frameError')).toBeInTheDocument();
      await userEvent.click(retry);
      await waitFor(() => expect(frameProps().sequenceFrame?.index).toBe(0));
      expect(
        screen.queryByText('annotate.sequence.frameError')
      ).not.toBeInTheDocument();
    });

    it('hides the texture and octree sub-tabs and cloning from the previous sample', async () => {
      const user = userEvent.setup();
      const fetchPrevious = vi.fn(() => Promise.resolve([]));
      const siblings = {
        data: [{...SAMPLE, id: 'sample-0', name: 'prev.ply'} as Sample, SEQUENCE],
        isLoading: false,
      };
      const {host} = sequenceHost({
        useSiblingSamples: () => siblings,
        useFetchAnnotations: () => fetchPrevious,
      });
      await renderReady(host);
      await user.click(screen.getByRole('tab', {name: 'annotate.tabs.sample'}));
      const sampleTabs = screen.getAllByRole('tablist')[1];
      expect(
        within(sampleTabs)
          .getAllByRole('tab')
          .map(tab => tab.getAttribute('aria-label'))
      ).toEqual(['annotate.tabs.tags', 'annotate.tabs.thumbnail']);

      await user.keyboard('{Control>}{Shift>}v{/Shift}{/Control}');
      expect(fetchPrevious).not.toHaveBeenCalled();
    });

    it('shows the timeline and the frame badge, and moves frames with the keys', async () => {
      const {host} = sequenceHost();
      await renderReady(host);
      expect(
        screen.getByRole('region', {name: 'annotate.timeline.title'})
      ).toBeInTheDocument();
      expect(screen.getByTestId('sequence-badge')).toBeInTheDocument();
      const frame = () => useAnnotationEditor.getState().currentFrame;
      const press = (key: string, shiftKey = false) => {
        let notPrevented = true;
        act(() => {
          notPrevented = window.dispatchEvent(
            new KeyboardEvent('keydown', {
              key,
              shiftKey,
              bubbles: true,
              cancelable: true,
            })
          );
        });
        return notPrevented;
      };
      expect(press('ArrowRight')).toBe(false);
      expect(frame()).toBe(1);
      press('End');
      expect(frame()).toBe(2);
      press('ArrowRight');
      expect(frame()).toBe(2);
      press('ArrowLeft', true);
      expect(frame()).toBe(0);
      press('Home');
      expect(frame()).toBe(0);
      expect(screen.getByTestId('timeline-frame')).toHaveTextContent('0 / 2');
    });

    it('plays to the last frame and stops there', async () => {
      const fast = {
        data: {...SEQUENCE, metadata: {...SEQUENCE.metadata, fps: 100}} as Sample,
        isLoading: false,
      };
      const {host} = sequenceHost({useSample: () => fast});
      await renderReady(host);
      await waitFor(() => expect(sequenceFramesReady()).toBe(true));
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', {key: ' ', bubbles: true, cancelable: true})
        );
      });
      expect(useAnnotationEditor.getState().isPlaying).toBe(true);
      await waitFor(() => expect(useAnnotationEditor.getState().isPlaying).toBe(false));
      expect(useAnnotationEditor.getState().currentFrame).toBe(2);
      // 끝에서 다시 누르면 처음부터 돈다(빠르게 돌아 다시 끝에 닿을 수 있어 지나간 프레임을 기록한다).
      const visited: number[] = [];
      const stop = useAnnotationEditor.subscribe(state =>
        visited.push(state.currentFrame)
      );
      await userEvent.click(screen.getByRole('button', {name: 'annotate.framePlay'}));
      stop();
      expect(visited[0]).toBe(0);
    });

    it('waits on a frame that has not loaded yet', async () => {
      const fast = {
        data: {...SEQUENCE, metadata: {...SEQUENCE.metadata, fps: 100}} as Sample,
        isLoading: false,
      };
      const stuck = vi.fn((_d: string, _s: string, index: number) =>
        index === 2 ? new Promise<Blob>(() => {}) : Promise.resolve(CONTENT)
      );
      const {host} = sequenceHost({
        useSample: () => fast,
        sequence: {getSampleFrameContent: stuck},
      });
      await renderReady(host);
      await waitFor(() => expect(frameProps().sequenceFrame?.index).toBe(0));
      await userEvent.click(screen.getByRole('button', {name: 'annotate.framePlay'}));
      await waitFor(() => expect(useAnnotationEditor.getState().currentFrame).toBe(1));
      await new Promise(resolve => setTimeout(resolve, 80));
      expect(useAnnotationEditor.getState()).toMatchObject({
        currentFrame: 1,
        isPlaying: true,
      });
      await userEvent.click(screen.getByRole('button', {name: 'annotate.framePause'}));
      expect(useAnnotationEditor.getState().isPlaying).toBe(false);
    });

    it('drops the sample tab when no sub-tab is left', async () => {
      const {host} = sequenceHost({tags: undefined, thumbnail: undefined});
      await renderReady(host);
      expect(screen.queryByRole('tab', {name: 'annotate.tabs.sample'})).toBeNull();
    });

    it('shows an error instead of a single cloud when the frame list does not match', async () => {
      const broken = {
        data: {...SEQUENCE, metadata: {frames: [{name: '0.pcd'}]}} as Sample,
        isLoading: false,
      };
      const {host, content, frameContent} = sequenceHost({useSample: () => broken});
      await renderReady(host);
      expect(screen.getByRole('alert')).toHaveTextContent('annotate.sequence.invalid');
      expect(content).not.toHaveBeenCalled();
      expect(frameContent).not.toHaveBeenCalled();
      expect(frameProps().sequenceFrame ?? null).toBeNull();
    });

    describe('tracks', () => {
      type Shown = {id: string; geometry: unknown; frameIndex?: number | null};
      const shown = () =>
        ((canvas.props as {annotations?: Shown[]}).annotations ?? []).map(a => a.id);
      const store = () => useAnnotationEditor.getState();
      const cuboidAt = (x: number): CuboidGeometry => ({
        position: [x, 0, 0],
        dimensions: [1, 1, 1],
        rotation: [0, 0, 0],
      });
      const keyframe = (id: string, frame: number, x: number) =>
        row({
          id,
          class_id: 'class-box',
          geometry_type: 'cuboid',
          geometry: cuboidAt(x),
          frame_index: frame,
          track_id: 't',
        });
      const TRACK = {
        data: [keyframe('k0', 0, 0), keyframe('k2', 2, 2)],
        isLoading: false,
      };

      async function openTrack(over: Partial<Editor3DHost> = {}) {
        const {host} = sequenceHost({useAnnotations: () => TRACK, ...over});
        await renderReady(host);
        await waitFor(() => expect(store().annotations).toHaveLength(2));
        await waitFor(() => expect(shown()).toEqual(['k0']));
      }

      it('draws keyframes on their frame and an interpolated object between them', async () => {
        await openTrack();
        act(() => store().setCurrentFrame(1));
        await waitFor(() => expect(shown()).toEqual(['virt_t_1']));
        const [virtual] = (canvas.props as {annotations: Shown[]}).annotations;
        expect(virtual.geometry).toMatchObject({position: [1, 0, 0]});
        // 객체 패널은 키프레임 둘을 트랙 묶음 하나로 보인다.
        expect(screen.getAllByTestId('track-group')).toHaveLength(1);
      });

      it('turns an edit of the interpolated object into one keyframe that one undo removes', async () => {
        await openTrack();
        act(() => store().setCurrentFrame(1));
        await waitFor(() => expect(shown()).toEqual(['virt_t_1']));
        const update = (
          canvas.props as {onUpdateCuboid: (id: string, g: unknown) => void}
        ).onUpdateCuboid;
        act(() => update('virt_t_1', cuboidAt(5)));
        expect(store().annotations.map(a => [a.frameIndex, a.trackId])).toEqual([
          [0, 't'],
          [2, 't'],
          [1, 't'],
        ]);
        const created = store().annotations[2];
        expect(created.geometry).toEqual(cuboidAt(5));
        expect(store().selectedIds).toEqual([created.id]);
        await waitFor(() => expect(shown()).toEqual([created.id]));

        await userEvent.keyboard('{Control>}z{/Control}');
        expect(store().annotations.map(a => a.id)).toEqual(['k0', 'k2']);
      });

      it.each([
        ['point_3d', {x: 0, y: 0, z: 0}, {x: 2, y: 0, z: 0}, {x: 9, y: 9, z: 9}],
        [
          'polyline_3d',
          {
            points: [
              [0, 0, 0],
              [1, 0, 0],
            ],
          },
          {
            points: [
              [2, 0, 0],
              [3, 0, 0],
            ],
          },
          {
            points: [
              [9, 0, 0],
              [9, 1, 0],
            ],
          },
        ],
        [
          'polygon_3d',
          {
            exterior: [
              [0, 0, 0],
              [1, 0, 0],
              [0, 1, 0],
            ],
          },
          {
            exterior: [
              [2, 0, 0],
              [3, 0, 0],
              [2, 1, 0],
            ],
          },
          {
            exterior: [
              [9, 0, 0],
              [9, 1, 0],
              [8, 1, 0],
            ],
          },
        ],
        [
          'keypoints_3d',
          {nodes: [{x: 0, y: 0, z: 0, v: 2}], edges: []},
          {nodes: [{x: 2, y: 0, z: 0, v: 2}], edges: []},
          {nodes: [{x: 9, y: 0, z: 0, v: 2}], edges: []},
        ],
      ] as const)(
        'turns an edit of an interpolated %s into a keyframe',
        async (type, first, last, edited) => {
          const rows = {
            data: [
              row({
                id: 'a',
                geometry_type: type,
                geometry: first,
                frame_index: 0,
                track_id: 'v',
              }),
              row({
                id: 'b',
                geometry_type: type,
                geometry: last,
                frame_index: 2,
                track_id: 'v',
              }),
            ],
            isLoading: false,
          };
          const {host} = sequenceHost({useAnnotations: () => rows});
          await renderReady(host);
          await waitFor(() => expect(store().annotations).toHaveLength(2));
          act(() => store().setCurrentFrame(1));
          await waitFor(() => expect(shown()).toEqual(['virt_v_1']));
          const update = (
            canvas.props as {onUpdateVector3D: (id: string, g: unknown) => void}
          ).onUpdateVector3D;
          act(() => update('virt_v_1', edited));
          expect(store().annotations).toHaveLength(3);
          expect(store().annotations[2]).toMatchObject({
            frameIndex: 1,
            trackId: 'v',
            geometryType: type,
            geometry: edited,
          });
        }
      );

      it('saves keyframes only, never interpolated objects', async () => {
        const replace = vi.fn(
          (vars: {sampleId: string; items: ReplaceAnnotationsItem[]}) =>
            Promise.resolve(vars.items.map((_, i) => row({id: `saved-${i}`})))
        );
        await openTrack({
          useReplaceAnnotations: () => ({
            mutate: () => {},
            mutateAsync: replace,
            isPending: false,
          }),
        });
        act(() => store().setCurrentFrame(1));
        await waitFor(() => expect(shown()).toEqual(['virt_t_1']));
        act(() => store().updateAnnotation('k2', {geometry: cuboidAt(4)}));
        await userEvent.keyboard('{Control>}s{/Control}');
        await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
        expect(
          replace.mock.calls[0][0].items.map(item => [item.frameIndex, item.trackId])
        ).toEqual([
          [0, 't'],
          [2, 't'],
        ]);
      });

      it('keeps the track selected across frames and adds and removes keyframes with N', async () => {
        await openTrack();
        act(() => store().setSelection(['k0']));
        act(() => store().setCurrentFrame(1));
        await waitFor(() => expect(store().selectedIds).toEqual(['virt_t_1']));

        await userEvent.keyboard('n');
        expect(store().annotations).toHaveLength(3);
        const added = store().annotations[2];
        expect(added).toMatchObject({frameIndex: 1, trackId: 't'});
        expect(added.geometry).toMatchObject({position: [1, 0, 0]});
        expect(store().selectedIds).toEqual([added.id]);

        await userEvent.keyboard('{Shift>}N{/Shift}');
        expect(store().annotations.map(a => a.id)).toEqual(['k0', 'k2']);
        expect(store().selectedIds).toEqual(['virt_t_1']);

        // 키프레임 프레임으로 가면 그 키프레임을 고른다.
        act(() => store().setCurrentFrame(2));
        await waitFor(() => expect(store().selectedIds).toEqual(['k2']));
      });

      describe('issues and tags', () => {
        const issue = (id: string, frame: number | null): Issue => ({
          id,
          sample_id: 'sample-1',
          author_id: 'user-1',
          author_email: null,
          pos_x: 0,
          pos_y: 0,
          pos_z: 0,
          frame_index: frame,
          status: 'open',
          resolved_by: null,
          resolved_at: null,
          comment_count: 0,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        });
        const ISSUES = {
          data: [issue('i0', 0), issue('i2', 2), issue('in', null)],
          isLoading: false,
        };
        const TAG_METAS = {
          data: [
            {
              id: 'tm-1',
              dataset_id: 'dataset-1',
              name: 'rain',
              color: '#3b82f6',
              value_type: 'none',
              applicable_to: 'sample',
              possible_values: null,
              created_at: '',
              updated_at: '',
            } satisfies TagMeta,
          ],
          isLoading: false,
        };
        const SAMPLE_TAGS = {
          data: [
            {
              id: 'st-1',
              sample_id: 'sample-1',
              tag_meta_id: 'tm-1',
              value: null,
              frame_index: 1,
              frame_end: 2,
            } satisfies SampleTag,
          ],
          isLoading: false,
        };
        const base = createFakeHost();
        const sceneIssueIds = () =>
          ((canvas.props as {issues: Issue[]}).issues ?? []).map(i => i.id);

        function openIssues(create = vi.fn()) {
          const {host} = sequenceHost({
            issues: {
              ...base.issues!,
              useSampleIssues: () => ISSUES,
              useCreateIssue: () => ({
                mutate: create,
                mutateAsync: create,
                isPending: false,
              }),
            },
            tags: {
              ...base.tags!,
              useTagMetas: () => TAG_METAS,
              useSampleTags: () => SAMPLE_TAGS,
            },
          });
          return renderReady(host);
        }

        it('shows only the shown frame issues and frameless ones in the scene', async () => {
          await openIssues();
          await waitFor(() => expect(frameProps().sequenceFrame?.index).toBe(0));
          expect(sceneIssueIds()).toEqual(['i0', 'in']);
          act(() => store().setCurrentFrame(2));
          await waitFor(() => expect(sceneIssueIds()).toEqual(['i2', 'in']));
        });

        it('seeks to the frame of a selected issue', async () => {
          await openIssues();
          act(() => store().setIsPlaying(true));
          act(() =>
            (canvas.props as {onSelectIssue: (id: string) => void}).onSelectIssue('i2')
          );
          expect(store()).toMatchObject({currentFrame: 2, isPlaying: false});
          // 프레임 없는 이슈는 프레임을 바꾸지 않는다.
          act(() =>
            (canvas.props as {onSelectIssue: (id: string) => void}).onSelectIssue('in')
          );
          expect(store().currentFrame).toBe(2);
        });

        it('pins a new issue to the current frame', async () => {
          const create = vi.fn();
          await openIssues(create);
          act(() => store().setCurrentFrame(1));
          const props = () =>
            canvas.props as {
              onPlaceComment: (x: number, y: number, z: number) => void;
              onSubmitCommentDraft: (body: string) => void;
            };
          act(() => props().onPlaceComment(1, 2, 3));
          act(() => props().onSubmitCommentDraft('look'));
          expect(create).toHaveBeenCalledWith(
            expect.objectContaining({body: 'look', frameIndex: 1}),
            expect.anything()
          );
        });

        it('draws frame-ranged sample tags on the timeline', async () => {
          await openIssues();
          const region = await screen.findByRole('region', {
            name: 'annotate.timeline.title',
          });
          expect(within(region).getByText('rain')).toBeInTheDocument();
        });
      });

      describe('point labels per frame', () => {
        const seg = (rle: string, count: number) => ({rle, count, instanceId: 1});
        const segRow = (id: string, frame: number | null, rle: string) =>
          row({
            id,
            class_id: 'class-seg',
            geometry_type: 'point_segmentation',
            geometry: seg(rle, frame === null ? 9 : frame + 1),
            frame_index: frame,
          });
        const SEGS = {
          data: [
            segRow('s0', 0, 'AAA'),
            segRow('s2', 2, 'CCC'),
            segRow('sn', null, 'NNN'),
          ],
          isLoading: false,
        };
        type SegProps = {
          segmentation?: Array<{classId: string; geometry: unknown}>;
          onFrameLeave?: (index: number, segs: unknown[]) => void;
        };
        const segProps = () => canvas.props as SegProps;
        const segFrames = () =>
          screen
            .queryAllByTestId('timeline-seg-frame')
            .map(el => Number(el.getAttribute('data-frame')));

        async function openSegs() {
          const replace = vi.fn(
            (vars: {sampleId: string; items: ReplaceAnnotationsItem[]}) =>
              Promise.resolve(vars.items.map((_, i) => row({id: `saved-${i}`})))
          );
          const {host} = sequenceHost({
            useAnnotations: () => SEGS,
            useReplaceAnnotations: () => ({
              mutate: () => {},
              mutateAsync: replace,
              isPending: false,
            }),
          });
          await renderReady(host);
          await waitFor(() => expect(frameProps().sequenceFrame?.index).toBe(0));
          return replace;
        }
        const savedSegs = (replace: ReturnType<typeof vi.fn>) =>
          (replace.mock.calls[0][0] as {items: ReplaceAnnotationsItem[]}).items
            .filter(item => item.geometryType === 'point_segmentation')
            .map(item => [item.frameIndex, (item.geometry as {rle: string}).rle]);

        it('hands the canvas the shown frame labels only', async () => {
          await openSegs();
          await waitFor(() =>
            expect(segProps().segmentation?.map(s => s.geometry)).toEqual([
              seg('AAA', 1),
            ])
          );
          act(() => store().setCurrentFrame(1));
          await waitFor(() => expect(frameProps().sequenceFrame?.index).toBe(1));
          expect(segProps().segmentation).toEqual([]);
          act(() => store().setCurrentFrame(2));
          await waitFor(() =>
            expect(segProps().segmentation?.map(s => s.geometry)).toEqual([
              seg('CCC', 3),
            ])
          );
        });

        it('saves frames it never touched exactly as received', async () => {
          const replace = await openSegs();
          canvas.segments = [{classId: 'class-seg', geometry: seg('XXX', 1)}];
          await userEvent.keyboard('{Control>}s{/Control}');
          await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
          expect(savedSegs(replace)).toEqual([
            [null, 'NNN'],
            [0, 'AAA'],
            [2, 'CCC'],
          ]);
        });

        it('keeps a painted frame when leaving and coming back, and saves it on its frame', async () => {
          const replace = await openSegs();
          // 0 프레임을 칠하고 떠나면 캔버스가 그 분할을 알린다.
          act(() =>
            segProps().onFrameLeave?.(0, [
              {classId: 'class-seg', geometry: seg('PPP', 1)},
            ])
          );
          act(() => store().setCurrentFrame(1));
          await waitFor(() => expect(frameProps().sequenceFrame?.index).toBe(1));
          // 1 프레임은 지금 칠하는 중이다(캔버스가 바뀌었다고 답한다).
          canvas.changed = true;
          canvas.segments = [{classId: 'class-seg', geometry: seg('QQQ', 2)}];
          act(() => store().setCurrentFrame(0));
          await waitFor(() => expect(frameProps().sequenceFrame?.index).toBe(0));
          expect(segProps().segmentation?.map(s => s.geometry)).toEqual([
            seg('PPP', 1),
          ]);
          expect(segFrames()).toEqual([0, 2]);

          await userEvent.keyboard('{Control>}s{/Control}');
          await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
          // 보이는 프레임(0)에서 캔버스가 바뀌었다고 답하면 캔버스의 것을 싣는다.
          expect(savedSegs(replace)).toEqual([
            [null, 'NNN'],
            [0, 'QQQ'],
            [2, 'CCC'],
          ]);
        });

        it('marks the painted frame on the timeline and pauses playback', async () => {
          await openSegs();
          act(() => store().setCurrentFrame(1));
          await waitFor(() => expect(frameProps().sequenceFrame?.index).toBe(1));
          act(() => store().setIsPlaying(true));
          act(() =>
            (canvas.props as {onSegmentationChange: () => void}).onSegmentationChange()
          );
          expect(store().isPlaying).toBe(false);
          expect(segFrames()).toEqual([0, 1, 2]);
        });
      });

      it('leaves the store alone when an interpolated object is deleted', async () => {
        await openTrack();
        act(() => store().setCurrentFrame(1));
        await waitFor(() => expect(shown()).toEqual(['virt_t_1']));
        act(() => store().setSelection(['virt_t_1']));
        const before = store().annotations;
        const steps = useAnnotationEditor.temporal.getState().pastStates.length;
        await userEvent.keyboard('{Delete}');
        expect(store().annotations).toBe(before);
        expect(useAnnotationEditor.temporal.getState().pastStates).toHaveLength(steps);
      });
    });
  });

  it('옥트리 스트리밍 중에는 세그멘테이션 도구를 끈다', async () => {
    await renderReady(makeHost({useSample: () => STREAMING_SAMPLE_QUERY}));
    const lasso = await screen.findByRole('button', {
      name: /^annotate\.tools\.segmentLasso/,
    });
    await waitFor(() => expect(lasso).toHaveAttribute('aria-disabled', 'true'));
    expect(
      screen.getByRole('button', {name: /^annotate\.tools\.segmentRect/})
    ).toHaveAttribute('aria-disabled', 'true');
    // 큐보이드처럼 세그멘테이션이 아닌 도구는 그대로 쓸 수 있다.
    expect(
      screen.getByRole('button', {name: /^annotate\.tools\.cuboid/})
    ).not.toHaveAttribute('aria-disabled');
  });

  it('옥트리 스트리밍 중에는 캔버스가 그리는 포인트 수를 옥트리 탭에 보여준다', async () => {
    const user = userEvent.setup();
    await renderReady(makeHost({useSample: () => STREAMING_SAMPLE_QUERY}));
    await user.click(screen.getByRole('tab', {name: 'annotate.tabs.sample'}));
    await user.click(screen.getByRole('tab', {name: 'annotate.tabs.octree'}));

    const label = await screen.findByText('annotate.octreeInfo.shownPoints');
    expect(label.nextElementSibling).toHaveTextContent('—');
    act(() => canvas.props.onLodShownPointsChange?.(1200));
    expect(label.nextElementSibling).toHaveTextContent((1200).toLocaleString());
    // 스트리밍 경로를 벗어나면 캔버스가 null 을 알린다.
    act(() => canvas.props.onLodShownPointsChange?.(null));
    expect(label.nextElementSibling).toHaveTextContent('—');
  });

  it('전체를 내려받아 열면 세그멘테이션 도구를 쓸 수 있다', async () => {
    await renderReady();
    expect(
      screen.getByRole('button', {name: /^annotate\.tools\.segmentLasso/})
    ).not.toHaveAttribute('aria-disabled');
  });

  it('사이드바 탭과 오브젝트 · 샘플 탭의 서브탭을 보인다', async () => {
    const user = userEvent.setup();
    await renderReady();

    const tabs = screen.getAllByRole('tablist');
    expect(
      within(tabs[0])
        .getAllByRole('tab')
        .map(tab => tab.getAttribute('aria-label'))
    ).toEqual([
      'annotate.tabs.objects',
      'annotate.tabs.classes',
      'annotate.tabs.sample',
      'annotate.tabs.issues',
      'annotate.tabs.settings',
    ]);
    // 오브젝트 탭은 목록 넷을 서브탭으로 나눈다.
    expect(
      within(tabs[1])
        .getAllByRole('tab')
        .map(tab => tab.getAttribute('aria-label'))
    ).toEqual([
      'annotate.tabs.objects',
      'annotate.tabs.points',
      'annotate.tabs.dimensions',
      'annotate.tabs.guides',
    ]);

    await user.click(within(tabs[0]).getByRole('tab', {name: 'annotate.tabs.sample'}));
    const sampleTabs = screen.getAllByRole('tablist')[1];
    expect(
      within(sampleTabs)
        .getAllByRole('tab')
        .map(tab => tab.getAttribute('aria-label'))
    ).toEqual([
      'annotate.tabs.tags',
      'annotate.tabs.texture',
      'annotate.tabs.thumbnail',
      'annotate.tabs.octree',
    ]);
  });

  describe('host feature bundles', () => {
    const UNLABELED_QUERY = {
      data: {...SAMPLE, status: 'unlabeled'} as Sample,
      isLoading: false,
    };

    function topTabs() {
      return within(screen.getAllByRole('tablist')[0])
        .getAllByRole('tab')
        .map(tab => tab.getAttribute('aria-label'));
    }

    async function sampleSubtabs(user: ReturnType<typeof userEvent.setup>) {
      await user.click(screen.getByRole('tab', {name: 'annotate.tabs.sample'}));
      return within(screen.getAllByRole('tablist')[1])
        .getAllByRole('tab')
        .map(tab => tab.getAttribute('aria-label'));
    }

    function pressLabelHotkey() {
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', {key: '1'}));
      });
    }

    it('hides the issue tab, comment tool and comment toggle without the issues bundle', async () => {
      const user = userEvent.setup();
      await renderReady(makeHost({issues: undefined}));
      expect(topTabs()).toEqual([
        'annotate.tabs.objects',
        'annotate.tabs.classes',
        'annotate.tabs.sample',
        'annotate.tabs.settings',
      ]);
      expect(
        screen.queryByRole('button', {name: 'annotate.tools.comment (C)'})
      ).not.toBeInTheDocument();
      // C 는 코멘트 도구를 고르지 않는다.
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', {key: 'c'}));
      });
      expect(useAnnotationEditor.getState().activeTool).not.toBe('comment');
      await user.click(screen.getByRole('tab', {name: 'annotate.tabs.settings'}));
      // 코멘트 보기는 오버레이 묶음에 있다. 묶음을 펼쳐 라벨 줄은 있고 코멘트 줄만 없는지 본다.
      await user.click(
        screen.getByRole('button', {
          name: name => name.startsWith('annotate.display.sections.overlays'),
        })
      );
      expect(screen.getByText('annotate.display.labels')).toBeInTheDocument();
      expect(screen.queryByText('annotate.display.comments')).not.toBeInTheDocument();
    });

    it('hides the tag subtab without the tags bundle and opens the texture subtab', async () => {
      const user = userEvent.setup();
      await renderReady(makeHost({tags: undefined}));
      expect(await sampleSubtabs(user)).toEqual([
        'annotate.tabs.texture',
        'annotate.tabs.thumbnail',
        'annotate.tabs.octree',
      ]);
      expect(screen.getByRole('tab', {name: 'annotate.tabs.texture'})).toHaveAttribute(
        'data-state',
        'active'
      );
    });

    it('hides the thumbnail subtab without the thumbnail bundle', async () => {
      const user = userEvent.setup();
      await renderReady(makeHost({thumbnail: undefined}));
      expect(await sampleSubtabs(user)).toEqual([
        'annotate.tabs.tags',
        'annotate.tabs.texture',
        'annotate.tabs.octree',
      ]);
    });

    it('shows the status buttons and marks the first edit in progress with the bundle', async () => {
      h.classes.data = [makeClass({id: 'l1', name: 'cat', hotkey: '1'})];
      const mutate = vi.fn();
      await renderReady(
        makeHost({
          useSample: () => UNLABELED_QUERY,
          sampleStatus: {
            useUpdateSampleStatus: () => ({
              mutate,
              mutateAsync: vi.fn(),
              isPending: false,
            }),
          },
        })
      );
      expect(
        screen.getByRole('radiogroup', {name: 'sampleGallery.tableStatus'})
      ).toBeInTheDocument();
      pressLabelHotkey();
      await waitFor(() => expect(mutate).toHaveBeenCalledWith({status: 'in_progress'}));
    });

    it('hides the status buttons and leaves the status alone without the bundle', async () => {
      h.classes.data = [makeClass({id: 'l1', name: 'cat', hotkey: '1'})];
      const update = vi.fn();
      await renderReady(
        makeHost({
          useSample: () => UNLABELED_QUERY,
          useUpdateSample: () => ({
            mutate: update,
            mutateAsync: update,
            isPending: false,
          }),
          sampleStatus: undefined,
        })
      );
      expect(
        screen.queryByRole('radiogroup', {name: 'sampleGallery.tableStatus'})
      ).not.toBeInTheDocument();
      pressLabelHotkey();
      expect(labelAnnotations()).toHaveLength(1);
      expect(update).not.toHaveBeenCalled();
    });

    it('saves a cuboid with every bundle missing', async () => {
      h.classes.data = [
        makeClass({id: 'class-box', name: 'car', geometry_type: 'cuboid'}),
      ];
      const replace = vi.fn(
        (vars: {sampleId: string; items: ReplaceAnnotationsItem[]}) =>
          Promise.resolve(vars.items.map((_, i) => row({id: `saved-${i}`})))
      );
      await renderReady(
        makeHost({
          useSample: () => UNLABELED_QUERY,
          issues: undefined,
          tags: undefined,
          sampleStatus: undefined,
          thumbnail: undefined,
          useReplaceAnnotations: () => ({
            mutate: () => {},
            mutateAsync: replace,
            isPending: false,
          }),
        })
      );
      const geometry: CuboidGeometry = {
        position: [1, 2, 3],
        dimensions: [4, 5, 6],
        rotation: [0, 0, 0],
      };
      act(() => {
        useAnnotationEditor
          .getState()
          .addAnnotation({classId: 'class-box', geometryType: 'cuboid', geometry});
      });
      await userEvent.keyboard('{Control>}s{/Control}');
      await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
      expect(replace.mock.calls[0][0]).toMatchObject({
        sampleId: 'sample-1',
        items: [
          expect.objectContaining({
            classId: 'class-box',
            geometryType: 'cuboid',
            geometry,
          }),
        ],
      });
    });
  });

  describe('manual save', () => {
    it('saves changed dimensions and guides with Ctrl+S instead of waiting for autosave', async () => {
      const replaceDimensions = vi.fn(() => Promise.resolve([]));
      const replaceGuides = vi.fn(() => Promise.resolve([]));
      await renderReady(
        makeHost({
          useReplaceSampleDimensions: () => ({
            mutate: () => {},
            mutateAsync: replaceDimensions,
            isPending: false,
          }),
          useReplaceSampleGuides: () => ({
            mutate: () => {},
            mutateAsync: replaceGuides,
            isPending: false,
          }),
        })
      );
      act(() => {
        useAnnotationEditor.getState().addDimension('aligned', {
          points: [
            [0, 0, 0],
            [1, 0, 0],
          ],
          plane: 'xy',
          offset: 0.5,
        });
      });
      // 치수선만 바뀌어도 저장할 것이 있다고 알린다.
      expect(screen.getByText('annotate.status.pending')).toBeInTheDocument();
      await userEvent.keyboard('{Control>}s{/Control}');
      await waitFor(() => expect(replaceDimensions).toHaveBeenCalledTimes(1));
      expect(replaceDimensions.mock.calls[0]).toEqual([
        expect.objectContaining({
          sampleId: 'sample-1',
          items: [expect.objectContaining({kind: 'aligned'})],
        }),
      ]);
      // 바뀌지 않은 가이드는 저장하지 않는다.
      expect(replaceGuides).not.toHaveBeenCalled();
      await waitFor(() =>
        expect(useAnnotationEditor.getState().areDimensionsDirty).toBe(false)
      );

      act(() => {
        useAnnotationEditor
          .getState()
          .addGuide('axis', {points: [[0, 0, 0]], axis: 'z'});
      });
      await userEvent.keyboard('{Control>}s{/Control}');
      await waitFor(() => expect(replaceGuides).toHaveBeenCalledTimes(1));
      expect(replaceDimensions).toHaveBeenCalledTimes(1);
    });
  });

  describe('classification labels', () => {
    it('adds then removes a sample label as its class hotkey is pressed twice', async () => {
      h.classes.data = [makeClass({id: 'l1', name: 'cat', hotkey: '1'})];
      await renderReady();

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', {key: '1'}));
      });
      expect(labelAnnotations()).toHaveLength(1);
      expect(labelAnnotations()[0]).toMatchObject({
        classId: 'l1',
        geometryType: 'classification',
        geometry: {},
        frameIndex: null,
        trackId: null,
      });

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', {key: '1'}));
      });
      expect(labelAnnotations()).toHaveLength(0);
    });

    it('keeps several labels on one sample and leaves the active class alone', async () => {
      h.classes.data = [
        makeClass({id: 'l1', name: 'cat', hotkey: '1'}),
        makeClass({id: 'l2', name: 'dog', hotkey: '2', sort_order: 1}),
      ];
      await renderReady();
      const activeClassBefore = useAnnotationEditor.getState().activeClassId;
      const toolBefore = useAnnotationEditor.getState().activeTool;

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', {key: '1'}));
        window.dispatchEvent(new KeyboardEvent('keydown', {key: '2'}));
      });

      expect(
        labelAnnotations()
          .map(a => a.classId)
          .sort()
      ).toEqual(['l1', 'l2']);
      expect(useAnnotationEditor.getState().activeClassId).toBe(activeClassBefore);
      expect(useAnnotationEditor.getState().activeTool).toBe(toolBefore);
    });

    it('toggles the label from the Classes panel row', async () => {
      const user = userEvent.setup();
      h.classes.data = [makeClass({id: 'l1', name: 'cat'})];
      await renderReady();

      await user.click(screen.getByRole('tab', {name: 'annotate.tabs.classes'}));
      await user.click(await screen.findByText('cat'));
      expect(labelAnnotations()).toHaveLength(1);

      await user.click(screen.getByText('cat'));
      expect(labelAnnotations()).toHaveLength(0);
    });

    it('arms a draw tool for shape classes instead of labeling', async () => {
      h.classes.data = [
        makeClass({id: 's1', name: 'car', geometry_type: 'cuboid', hotkey: '1'}),
      ];
      await renderReady();

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', {key: '1'}));
      });

      expect(labelAnnotations()).toHaveLength(0);
      expect(useAnnotationEditor.getState().activeClassId).toBe('s1');
      expect(useAnnotationEditor.getState().activeTool).toBe('cuboid');
    });
  });
});
