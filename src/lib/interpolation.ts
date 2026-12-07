/**
 * 시퀀스의 트랙 보간. 키프레임 사이 프레임의 도형을 앞뒤 키프레임에서 만든다. 찾기(`locate`)는 cvp-labeling-2d 의
 * `lib/interpolation.ts` 를 옮겼고, 도형별 보간은 3D 꼴로 새로 썼다. 보간할 수 없으면 null 을 돌려주고, 부른 쪽이 앞
 * 키프레임을 그대로 쓴다.
 */
import {interpolateEulerXYZ} from '@/lib/rotation';
import type {
  AnnotationGeometry,
  CuboidGeometry,
  GeometryType,
  Keypoints3DGeometry,
  Point3DGeometry,
  Polygon3DGeometry,
  Polyline3DGeometry,
} from '@/types/dataset';

export interface Keyframe<G = AnnotationGeometry> {
  frame: number;
  geometry: G;
}

type Vec3 = [number, number, number];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

type Located<G> =
  {kind: 'exact'; geometry: G} | {kind: 'between'; prev: G; next: G; t: number};

/**
 * `frame` 이 키프레임 가운데 어디인지 찾는다. 키프레임 위면 `exact`, 둘 사이면 `between`(섞는 비율 `t`)이다.
 * 키프레임의 범위 밖이거나, 키프레임이 하나뿐인데 그 프레임이 아니면 null 이다. 키프레임은 정렬되어 있지 않아도 된다.
 */
export function locate<G>(
  frame: number,
  keyframes: Array<Keyframe<G>>
): Located<G> | null {
  if (keyframes.length === 0) return null;
  const sorted = [...keyframes].sort((a, b) => a.frame - b.frame);
  if (sorted.length === 1) {
    return sorted[0].frame === frame
      ? {kind: 'exact', geometry: sorted[0].geometry}
      : null;
  }
  if (frame < sorted[0].frame || frame > sorted[sorted.length - 1].frame) return null;
  for (let i = 0; i < sorted.length - 1; i++) {
    const prev = sorted[i];
    const next = sorted[i + 1];
    if (frame === prev.frame) return {kind: 'exact', geometry: prev.geometry};
    if (frame === next.frame) return {kind: 'exact', geometry: next.geometry};
    if (frame > prev.frame && frame < next.frame) {
      const span = next.frame - prev.frame;
      const t = span > 0 ? (frame - prev.frame) / span : 0;
      return {kind: 'between', prev: prev.geometry, next: next.geometry, t};
    }
  }
  return null;
}

/** 큐보이드: 중심 · 치수는 선형, 회전은 짧은 쪽으로 잇는다(`interpolateEulerXYZ`). */
export function interpolateCuboid(
  frame: number,
  keyframes: Array<Keyframe<CuboidGeometry>>
): CuboidGeometry | null {
  const at = locate(frame, keyframes);
  if (!at) return null;
  if (at.kind === 'exact') return at.geometry;
  const {prev, next, t} = at;
  return {
    position: lerpVec3(prev.position, next.position, t),
    dimensions: lerpVec3(prev.dimensions, next.dimensions, t),
    rotation: interpolateEulerXYZ(prev.rotation, next.rotation, t),
  };
}

export function interpolatePoint3D(
  frame: number,
  keyframes: Array<Keyframe<Point3DGeometry>>
): Point3DGeometry | null {
  const at = locate(frame, keyframes);
  if (!at) return null;
  if (at.kind === 'exact') return at.geometry;
  const {prev, next, t} = at;
  return {
    x: lerp(prev.x, next.x, t),
    y: lerp(prev.y, next.y, t),
    z: lerp(prev.z, next.z, t),
  };
}

function blendPoints(a: Vec3[], b: Vec3[], t: number): Vec3[] {
  return a.map((p, i) => lerpVec3(p, b[i], t));
}

/** 꼭짓점마다 잇는다. 꼭짓점 수가 다르면 짝이 없어 null 이다. */
export function interpolatePolyline3D(
  frame: number,
  keyframes: Array<Keyframe<Polyline3DGeometry>>
): Polyline3DGeometry | null {
  const at = locate(frame, keyframes);
  if (!at) return null;
  if (at.kind === 'exact') return at.geometry;
  const {prev, next, t} = at;
  if (prev.points.length !== next.points.length) return null;
  return {points: blendPoints(prev.points, next.points, t)};
}

export function interpolatePolygon3D(
  frame: number,
  keyframes: Array<Keyframe<Polygon3DGeometry>>
): Polygon3DGeometry | null {
  const at = locate(frame, keyframes);
  if (!at) return null;
  if (at.kind === 'exact') return at.geometry;
  const {prev, next, t} = at;
  if (prev.exterior.length !== next.exterior.length) return null;
  return {exterior: blendPoints(prev.exterior, next.exterior, t)};
}

/** 관절의 좌표만 잇는다. 보임 · 이름 · 뼈대는 앞 키프레임의 것이다. 관절 수가 다르면 null 이다. */
export function interpolateKeypoints3D(
  frame: number,
  keyframes: Array<Keyframe<Keypoints3DGeometry>>
): Keypoints3DGeometry | null {
  const at = locate(frame, keyframes);
  if (!at) return null;
  if (at.kind === 'exact') return at.geometry;
  const {prev, next, t} = at;
  if (prev.nodes.length !== next.nodes.length) return null;
  return {
    ...prev,
    nodes: prev.nodes.map((node, i) => ({
      ...node,
      x: lerp(node.x, next.nodes[i].x, t),
      y: lerp(node.y, next.nodes[i].y, t),
      z: lerp(node.z, next.nodes[i].z, t),
    })),
  };
}

/**
 * 지오메트리에 맞는 보간으로 보낸다. 보간하지 않는 것(점 분할 · 분류)이거나 앞뒤 키프레임의 꼴이 맞지 않으면 null
 * 이고, 부른 쪽이 앞 키프레임을 쓴다.
 */
export function interpolateGeometry(
  type: GeometryType,
  frame: number,
  keyframes: Array<Keyframe>
): AnnotationGeometry | null {
  switch (type) {
    case 'cuboid':
      return interpolateCuboid(frame, keyframes as Array<Keyframe<CuboidGeometry>>);
    case 'point_3d':
      return interpolatePoint3D(frame, keyframes as Array<Keyframe<Point3DGeometry>>);
    case 'polyline_3d':
      return interpolatePolyline3D(
        frame,
        keyframes as Array<Keyframe<Polyline3DGeometry>>
      );
    case 'polygon_3d':
      return interpolatePolygon3D(
        frame,
        keyframes as Array<Keyframe<Polygon3DGeometry>>
      );
    case 'keypoints_3d':
      return interpolateKeypoints3D(
        frame,
        keyframes as Array<Keyframe<Keypoints3DGeometry>>
      );
    default:
      return null;
  }
}
