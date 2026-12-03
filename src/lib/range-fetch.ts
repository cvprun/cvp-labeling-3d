/**
 * HTTP Range 부분 다운로드 유틸.
 *
 * COPC(octree) 노드를 바이트 구간 단위로 받아오는 스트리밍 LOD 렌더러가
 * 소비한다. Worker content 엔드포인트(206 Partial Content)와 S3 presigned URL
 * (스토리지 직접 Range) 양쪽에 동일하게 동작한다. 인증 헤더가 필요하면
 * `init.headers` 로 넘긴다(presigned URL 은 불필요).
 */

export interface RangeFetchResult {
  /** 요청한 구간의 바이트. */
  data: ArrayBuffer;
  /** 오브젝트 전체 크기(Content-Range total). 알 수 없으면 data 길이. */
  totalSize: number;
  /** 서버가 206 으로 부분 응답했는지. 200(전체 응답)이면 false. */
  partial: boolean;
}

export interface ByteRangeRequest {
  offset: number;
  /** 생략 시 오브젝트 끝까지. */
  length?: number;
}

/** `url` 의 `range` 구간을 받아온다. */
export async function fetchRange(
  url: string,
  range: ByteRangeRequest,
  init?: RequestInit
): Promise<RangeFetchResult> {
  const headers = new Headers(init?.headers);
  const end = range.length != null ? range.offset + range.length - 1 : '';
  headers.set('Range', `bytes=${range.offset}-${end}`);

  const res = await fetch(url, {...init, headers});
  if (!res.ok) {
    throw new Error(`Range fetch failed: ${res.status}`);
  }

  const buffer = await res.arrayBuffer();

  if (res.status === 206) {
    const match = /\/(\d+)\s*$/.exec(res.headers.get('Content-Range') ?? '');
    return {
      data: buffer,
      totalSize: match ? Number(match[1]) : buffer.byteLength,
      partial: true,
    };
  }

  // 서버가 Range 를 무시하고 200 전체 응답을 준 경우: 요청 구간으로 잘라
  // "이 바이트들을 달라"는 계약을 지킨다(전체를 받았으므로 폴백일 뿐).
  const total = buffer.byteLength;
  const start = Math.min(range.offset, total);
  const sliceEnd = range.length != null ? Math.min(start + range.length, total) : total;
  return {data: buffer.slice(start, sliceEnd), totalSize: total, partial: false};
}
