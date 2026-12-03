/**
 * 브라우저 안에서 옥트리(CVPO)를 만든다. labeling.cvp.run 의 `lib/sample-octree.ts`(`uploadSampleOctree`)에서
 * 올리기를 뺀 것이다. 만들기는 라이브러리의 CVPO 워커가 한다. 취소하면 워커를 끝낸다(comlink 는 죽은 워커의
 * 호출을 끝내지 않는다).
 */
import type {OctreeUploadStage} from '@cvprun/labeling-3d';
import {buildCvpoOffThread, terminateCvpoWorker} from '@cvprun/labeling-3d/pointcloud';

import type {OctreeInfo} from '~/host/actions';

export interface BuiltOctree {
  blob: Blob;
  info: OctreeInfo;
}

function abortError() {
  return new DOMException('옥트리 만들기를 취소했습니다', 'AbortError');
}

/** `promise` 를 기다리되 `signal` 이 끊기면 바로 `AbortError` 로 거절한다. */
function abortable<T>(
  promise: Promise<T>,
  signal: AbortSignal | undefined
): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, {once: true});
    promise.then(
      value => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    );
  });
}

export async function buildOctree(
  file: Blob,
  fileName: string,
  onProgress?: (stage: OctreeUploadStage, fraction: number) => void,
  signal?: AbortSignal
): Promise<BuiltOctree> {
  // 워커의 진행 알림은 결과와 다른 통로로 온다(comlink 의 콜백 프록시). 끝난 뒤에 늦게 온 알림이 편집기의
  // 진행 창을 다시 열지 않게 버린다. labeling 은 뒤에 올리기 단계가 있어 드러나지 않는다.
  let settled = false;
  let built;
  try {
    built = await abortable(
      buildCvpoOffThread(file, fileName, {}, (stage, fraction) => {
        if (!settled) onProgress?.(stage, fraction);
      }),
      signal
    );
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') terminateCvpoWorker();
    throw err;
  } finally {
    settled = true;
  }
  const blob = new Blob(built.parts as BlobPart[]);
  // 올릴 곳이 없으므로 올리기 단계는 바로 끝난다.
  onProgress?.('upload', 1);
  return {
    blob,
    info: {
      pointCount: built.header.pointCount,
      nodeCount: built.nodeCount,
      span: built.header.halfSize * 2,
    },
  };
}
