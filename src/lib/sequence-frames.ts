/**
 * 시퀀스의 한 프레임에 보이는 객체를 계산한다(docs/guides/host-port.md "시퀀스"). 스토어는 키프레임만 들고,
 * 키프레임 사이의 프레임에는 보간한 가상 객체(`virt_<trackId>_<frame>`)를 만들어 보인다. 가상 객체는 스토어에 넣지
 * 않으므로 저장 항목 · 되돌리기 기록에 섞이지 않는다. 고치면 부른 쪽이 그 프레임의 키프레임으로 만든다.
 */
import {interpolateGeometry, type Keyframe} from '@/lib/interpolation';
import type {
  AnnotationGeometry,
  CuboidGeometry,
  GeometryType,
  Keypoints3DGeometry,
  Point3DGeometry,
  Polygon3DGeometry,
  Polyline3DGeometry,
} from '@/types/dataset';

/** 이 파일이 읽는 칸. 스토어의 객체(`EditorAnnotation`)가 만족한다. */
export interface FrameAnnotation {
  id: string;
  serverId: string | null;
  classId: string;
  geometryType: GeometryType;
  geometry: AnnotationGeometry;
  isLocked: boolean;
  isHidden: boolean;
  frameIndex?: number | null;
  trackId?: string | null;
}

/** 한 프레임에서 트랙 객체의 상태. 시간줄 · 객체 패널이 보인다. */
export type TrackFrameState = 'keyframe' | 'interpolated' | 'outside';

const VIRTUAL_ID = /^virt_(.+)_(\d+)$/;

export function virtualId(trackId: string, frame: number): string {
  return `virt_${trackId}_${frame}`;
}

/** 가상 객체의 id 면 트랙과 프레임을, 아니면 null 을 준다. */
export function parseVirtualId(id: string): {trackId: string; frame: number} | null {
  const match = VIRTUAL_ID.exec(id);
  return match ? {trackId: match[1], frame: Number(match[2])} : null;
}

export function isVirtualId(id: string): boolean {
  return VIRTUAL_ID.test(id);
}

function hasFrame(a: FrameAnnotation): a is FrameAnnotation & {frameIndex: number} {
  return typeof a.frameIndex === 'number';
}

/** 트랙의 키프레임(프레임 순). */
export function trackKeyframes<A extends FrameAnnotation>(
  annotations: readonly A[],
  trackId: string
): A[] {
  return annotations
    .filter(a => a.trackId === trackId && hasFrame(a))
    .sort((a, b) => (a.frameIndex as number) - (b.frameIndex as number));
}

/** 트랙이 `frame` 에서 키프레임인가, 보간되는가, 구간 밖인가. */
export function trackFrameState(
  annotations: readonly FrameAnnotation[],
  trackId: string,
  frame: number
): TrackFrameState {
  const keys = trackKeyframes(annotations, trackId);
  if (keys.some(a => a.frameIndex === frame)) return 'keyframe';
  if (keys.length < 2) return 'outside';
  const first = keys[0].frameIndex as number;
  const last = keys[keys.length - 1].frameIndex as number;
  return frame > first && frame < last ? 'interpolated' : 'outside';
}

/**
 * 키프레임 사이 `frame` 의 가상 객체. 도형은 보간하고, 보간할 수 없으면(꼭짓점 수가 다르다 등) 바로 앞 키프레임의
 * 도형을 쓴다. 클래스 · 잠금 · 숨김도 앞 키프레임을 따른다. 구간 밖이면 null 이다.
 */
function synthesize<A extends FrameAnnotation>(
  keys: A[],
  trackId: string,
  frame: number
): A | null {
  const first = keys[0].frameIndex as number;
  const last = keys[keys.length - 1].frameIndex as number;
  if (keys.length < 2 || frame < first || frame > last) return null;
  let template = keys[0];
  for (const key of keys) {
    if ((key.frameIndex as number) <= frame) template = key;
  }
  const frames: Keyframe[] = keys.map(a => ({
    frame: a.frameIndex as number,
    geometry: a.geometry,
  }));
  const geometry =
    interpolateGeometry(template.geometryType, frame, frames) ?? template.geometry;
  return {
    ...template,
    id: virtualId(trackId, frame),
    serverId: null,
    geometry,
    frameIndex: frame,
    trackId,
  };
}

/**
 * `frame` 에 보이는 객체. 스토어의 순서를 지킨다.
 *
 * - 프레임이 없는 행(`frameIndex` 가 null)은 모든 프레임에 보인다(분류 · 가져온 행)
 * - 프레임이 `frame` 인 행은 그대로 보인다
 * - 트랙이 `frame` 에 키프레임이 없으면 첫 키프레임 자리에 가상 객체를 둔다(구간 안에서만)
 */
export function annotationsAtFrame<A extends FrameAnnotation>(
  annotations: readonly A[],
  frame: number
): A[] {
  const tracksOnFrame = new Set<string>();
  const byTrack = new Map<string, A[]>();
  for (const a of annotations) {
    if (!hasFrame(a) || !a.trackId) continue;
    if (a.frameIndex === frame) tracksOnFrame.add(a.trackId);
    const list = byTrack.get(a.trackId) ?? [];
    list.push(a);
    byTrack.set(a.trackId, list);
  }
  const out: A[] = [];
  const emitted = new Set<string>();
  for (const a of annotations) {
    if (!hasFrame(a) || a.frameIndex === frame) {
      out.push(a);
      continue;
    }
    const trackId = a.trackId;
    if (!trackId || tracksOnFrame.has(trackId) || emitted.has(trackId)) continue;
    emitted.add(trackId);
    const keys = (byTrack.get(trackId) ?? []).sort(
      (x, y) => (x.frameIndex as number) - (y.frameIndex as number)
    );
    const virtual = synthesize(keys, trackId, frame);
    if (virtual) out.push(virtual);
  }
  return out;
}

/** 객체 id(가상이면 그 트랙)의 트랙. 트랙이 없으면 null 이다. */
export function trackOfId(
  annotations: readonly FrameAnnotation[],
  id: string
): string | null {
  return (
    parseVirtualId(id)?.trackId ?? annotations.find(a => a.id === id)?.trackId ?? null
  );
}

/**
 * 프레임을 옮길 때 선택을 따라가게 한다. 트랙에 든 객체는 `frame` 에 보이는 같은 트랙의 객체(키프레임 또는 가상
 * 객체)로 바꾸고, 그 프레임에 트랙이 없으면(구간 밖) 그대로 둔다(N 으로 이어 갈 수 있게). 트랙이 없는 객체도 그대로
 * 둔다. 바뀐 것이 없으면 같은 배열을 준다.
 */
export function followSelection(
  selectedIds: readonly string[],
  annotations: readonly FrameAnnotation[],
  frame: number
): readonly string[] {
  if (selectedIds.length === 0) return selectedIds;
  const visibleByTrack = new Map<string, string>();
  for (const a of annotationsAtFrame(annotations, frame)) {
    if (a.trackId) visibleByTrack.set(a.trackId, a.id);
  }
  const next: string[] = [];
  for (const id of selectedIds) {
    const trackId = trackOfId(annotations, id);
    const moved = (trackId && visibleByTrack.get(trackId)) || id;
    if (!next.includes(moved)) next.push(moved);
  }
  const same =
    next.length === selectedIds.length && next.every((id, i) => id === selectedIds[i]);
  return same ? selectedIds : next;
}

function mean(points: ReadonlyArray<readonly [number, number, number]>) {
  if (points.length === 0) return null;
  const sum = [0, 0, 0];
  for (const p of points) for (let k = 0; k < 3; k++) sum[k] += p[k];
  return sum.map(v => v / points.length) as [number, number, number];
}

/** 트랙 경로에 쓰는 도형의 중심. 3D 도형이 아니면 null 이다. */
export function geometryCenter(
  type: GeometryType,
  geometry: AnnotationGeometry
): [number, number, number] | null {
  switch (type) {
    case 'cuboid':
      return [...(geometry as CuboidGeometry).position];
    case 'point_3d': {
      const g = geometry as Point3DGeometry;
      return [g.x, g.y, g.z];
    }
    case 'polyline_3d':
      return mean((geometry as Polyline3DGeometry).points);
    case 'polygon_3d':
      return mean((geometry as Polygon3DGeometry).exterior);
    case 'keypoints_3d':
      return mean(
        (geometry as Keypoints3DGeometry).nodes.map(n => [n.x, n.y, n.z] as const)
      );
    default:
      return null;
  }
}
