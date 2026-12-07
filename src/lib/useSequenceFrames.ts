/**
 * 시퀀스 샘플의 프레임을 캔버스에 댄다. 프레임 캐시(`sequence-frame-cache.ts`)를 샘플마다 하나 만들고, 지금 프레임을
 * 옮기면 그 둘레를 미리 읽는다. 지금 프레임이 아직 없으면 마지막으로 보인 프레임을 그대로 둔다(빈 화면이 없다).
 * 시퀀스가 아니면(`meta` 가 null) 아무것도 만들지 않는다.
 */
import {useEffect, useMemo, useState, useSyncExternalStore} from 'react';

import type {SequenceFrameInput} from '@/components/PointCloudCanvas';
import type {Editor3DSequenceFeature, SampleDownloadProgress} from '@/host/host';
import {parseLasHeader} from '@/lib/point-cloud-las';
import type {ParsedPointCloud} from '@/lib/point-cloud-parse';
import {parsePointCloudOffThread} from '@/lib/point-cloud-worker-proxy';
import type {SampleSequenceMeta} from '@/lib/sample-meta';
import {createFrameCache, type FrameStatus} from '@/lib/sequence-frame-cache';
import {createOriginAligner} from '@/lib/sequence-origin';

export interface SequenceFrames {
  /** 캔버스에 줄 프레임. 첫 프레임을 읽기 전에는 null 이다. */
  frame: SequenceFrameInput | null;
  /** 지금 프레임의 상태. */
  status: FrameStatus;
  /** 지금 프레임을 받는 진행(첫 프레임의 덮개가 쓴다). */
  progress: SampleDownloadProgress | null;
  /** 읽어 둔 프레임(오름차순). 시간줄의 띠가 쓴다. */
  readyFrames: number[];
  isReady: (index: number) => boolean;
  /** 지금 프레임을 다시 읽는다(실패했을 때). */
  retry: () => void;
}

const NO_FRAMES: number[] = [];
const noopSubscribe = () => () => {};
const zero = () => 0;

class FrameAbortError extends Error {
  constructor() {
    super('frame load aborted');
    this.name = 'AbortError';
  }
}

export function useSequenceFrames(params: {
  datasetId: string | undefined;
  sampleId: string | undefined;
  meta: SampleSequenceMeta | null;
  feature: Editor3DSequenceFeature | null;
  currentFrame: number;
}): SequenceFrames {
  const {datasetId, sampleId, meta, feature, currentFrame} = params;
  const [progress, setProgress] = useState<{
    key: string;
    index: number;
    value: SampleDownloadProgress;
  } | null>(null);

  // 샘플 행을 다시 읽어 메타가 새 객체가 되어도, 프레임 목록이 같으면 캐시를 그대로 쓴다.
  const framesKey = meta ? meta.frames.map(f => f.name).join('\n') : null;
  const key = sampleId && framesKey !== null ? `${sampleId}\n${framesKey}` : null;
  const cache = useMemo(() => {
    if (!feature || !datasetId || !sampleId || framesKey === null) return null;
    const names = framesKey.split('\n');
    const cacheKey = `${sampleId}\n${framesKey}`;
    // LAS · LAZ 프레임은 모두 첫 프레임의 이동량에 맞춘다(`sequence-origin.ts`).
    const aligner = createOriginAligner(async () => {
      if (!/\.la[sz]$/i.test(names[0])) return null;
      const first = await feature.getSampleFrameContent(datasetId, sampleId, 0);
      return parseLasHeader(await first.slice(0, 375).arrayBuffer()).min;
    });
    return createFrameCache<ParsedPointCloud>({
      frameCount: names.length,
      size: cloud => cloud.count,
      load: async (index, signal) => {
        const blob = await feature.getSampleFrameContent(
          datasetId,
          sampleId,
          index,
          value => {
            if (!signal.aborted) setProgress({key: cacheKey, index, value});
          }
        );
        if (signal.aborted) throw new FrameAbortError();
        const buffer = await blob.arrayBuffer();
        if (signal.aborted) throw new FrameAbortError();
        const cloud = await parsePointCloudOffThread(buffer, names[index]);
        if (signal.aborted) throw new FrameAbortError();
        return aligner.align(index, cloud);
      },
    });
  }, [feature, datasetId, sampleId, framesKey]);

  useEffect(() => () => cache?.dispose(), [cache]);
  useEffect(() => {
    cache?.focus(currentFrame);
  }, [cache, currentFrame]);

  const version = useSyncExternalStore(
    cache ? cache.subscribe : noopSubscribe,
    cache ? cache.version : zero
  );

  const readyCloud = cache && version >= 0 ? cache.get(currentFrame) : undefined;
  const frame = useMemo<SequenceFrameInput | null>(
    () => (key && readyCloud ? {key, index: currentFrame, cloud: readyCloud} : null),
    [key, currentFrame, readyCloud]
  );
  // 지금 프레임이 아직 없으면 마지막으로 보인 프레임을 둔다(같은 시퀀스 안에서만).
  const [shown, setShown] = useState<SequenceFrameInput | null>(null);
  if (frame && frame !== shown) setShown(frame);
  const visible = frame ?? (shown && shown.key === key ? shown : null);

  const status: FrameStatus = cache ? cache.status(currentFrame) : 'idle';
  const readyFrames = useMemo(
    () => (cache && version >= 0 ? cache.readyFrames() : NO_FRAMES),
    [cache, version]
  );

  return {
    frame: visible,
    status,
    progress:
      progress && progress.key === key && progress.index === currentFrame
        ? progress.value
        : null,
    readyFrames,
    isReady: index => cache?.status(index) === 'ready',
    retry: () => cache?.retry(currentFrame),
  };
}
