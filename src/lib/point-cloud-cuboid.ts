/**
 * 큐보이드 ↔ 포인트 클라우드 순수 기하.
 *
 * "박스 안 점을 인스턴스로 칠하기"가 쓰는 두 판정을 컴포넌트 밖에 둔다:
 * 어떤 점이 큐보이드 안에 있는지, 그리고 칠할 때 어느 클래스를 붙일지.
 * three 없이 평면 배열만 다루므로 jsdom 에서 그대로 테스트된다.
 */
import type {ClassDef, CuboidGeometry, GeometryType} from '@/types/dataset';

export interface PointsInCuboidOptions {
  /** 0 인 점은 제외(숨긴 점). 길이가 점 개수와 다르면 무시. */
  visibility?: Uint8Array | null;
  /**
   * 반너비에 더할 여유. 비율(`ratio`)과 절대값(`min`) 중 큰 쪽을 쓴다.
   * 없으면 정확히 박스 안만.
   */
  margin?: {ratio: number; min: number};
}

/**
 * 큐보이드(중심·치수·XYZ 오일러 회전) 안에 들어가는 점의 인덱스.
 *
 * three 의 `Euler` 기본 순서 'XYZ' 와 같은 행렬 R = Rx·Ry·Rz 를 만들고, 각 점의
 * 오프셋에 Rᵀ 를 곱해 박스 로컬 좌표로 옮긴 뒤 반너비와 비교한다. 요·피치·롤
 * 모두 반영된다.
 */
export function pointsInCuboid(
  positions: Float32Array,
  cuboid: CuboidGeometry,
  options: PointsInCuboidOptions = {}
): Uint32Array {
  const [cx, cy, cz] = cuboid.position;
  const [rx, ry, rz] = cuboid.rotation;
  const a = Math.cos(rx);
  const b = Math.sin(rx);
  const c = Math.cos(ry);
  const d = Math.sin(ry);
  const e = Math.cos(rz);
  const f = Math.sin(rz);
  const ae = a * e;
  const af = a * f;
  const be = b * e;
  const bf = b * f;
  // three `Matrix4.makeRotationFromEuler('XYZ')` 의 3×3 부분.
  const m11 = c * e;
  const m12 = -c * f;
  const m13 = d;
  const m21 = af + be * d;
  const m22 = ae - bf * d;
  const m23 = -b * c;
  const m31 = bf - ae * d;
  const m32 = be + af * d;
  const m33 = a * c;
  const half = (dim: number) => {
    const h = dim / 2;
    if (!options.margin) return h;
    return h + Math.max(options.margin.min, dim * options.margin.ratio);
  };
  const hx = half(cuboid.dimensions[0]);
  const hy = half(cuboid.dimensions[1]);
  const hz = half(cuboid.dimensions[2]);
  const count = Math.floor(positions.length / 3);
  const vis =
    options.visibility && options.visibility.length === count
      ? options.visibility
      : null;
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    if (vis && vis[i] === 0) continue;
    const dx = positions[i * 3] - cx;
    const dy = positions[i * 3 + 1] - cy;
    const dz = positions[i * 3 + 2] - cz;
    // local = Rᵀ · d  (열 = 행렬의 행).
    const l0 = m11 * dx + m21 * dy + m31 * dz;
    if (Math.abs(l0) > hx) continue;
    const l1 = m12 * dx + m22 * dy + m32 * dz;
    if (Math.abs(l1) > hy) continue;
    const l2 = m13 * dx + m23 * dy + m33 * dz;
    if (Math.abs(l2) > hz) continue;
    out.push(i);
  }
  return Uint32Array.from(out);
}

function classAccepts(c: ClassDef, geom: GeometryType): boolean {
  return c.geometry_type === geom || c.geometry_type === 'any';
}

/**
 * 큐보이드 안 점에 붙일 `point_segmentation` 클래스를 고른다. 우선순위:
 *
 * 1. 큐보이드의 클래스가 점 세그를 받으면(`any`) 그대로
 * 2. 큐보이드 클래스와 이름이 같은 점 세그 클래스 (박스용·점용을 따로 만든 흔한 구성)
 * 3. 활성 클래스가 점 세그를 받으면 그것
 * 4. 첫 번째 점 세그 클래스
 *
 * 하나도 없으면 null — 호출측이 클래스 생성을 안내한다.
 */
export function resolveCuboidPaintClassId(
  classes: readonly ClassDef[],
  cuboidClassId: string,
  activeClassId: string | null | undefined
): string | null {
  const own = classes.find(c => c.id === cuboidClassId);
  if (own && classAccepts(own, 'point_segmentation')) return own.id;
  const compatible = classes.filter(c => classAccepts(c, 'point_segmentation'));
  if (compatible.length === 0) return null;
  if (own) {
    const sameName = compatible.find(
      c => c.name.trim().toLowerCase() === own.name.trim().toLowerCase()
    );
    if (sameName) return sameName.id;
  }
  const active = activeClassId
    ? compatible.find(c => c.id === activeClassId)
    : undefined;
  return (active ?? compatible[0]).id;
}
