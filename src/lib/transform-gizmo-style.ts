/**
 * 큐보이드 트랜스폼 기즈모(three.js `TransformControls`) 시각 스타일.
 *
 * three 기본 기즈모는 원색(0xff0000/0x00ff00/0x0000ff)에, 축 막대는 단면이
 * 삼각형인 실린더(radialSegments 3)·회전 링은 단면 3각 토러스라서 화면에서
 * 각지고 색이 튄다. 이 모듈은 갓 생성한 컨트롤에
 *
 * 1. 내비게이션 기즈모(`ViewportGizmo`)와 같은 축 색,
 * 2. 매끄러운 원통/토러스로 다시 만든 핸들 지오메트리(둥근 중심 핸들, 모서리
 *    브래킷이 붙은 평면 핸들)
 *
 * 를 입힌다. 히트 영역(picker)과 드래그 로직은 건드리지 않으므로 클릭 판정은
 * three 기본값 그대로다.
 *
 * three 는 인자로 주입받는다(캔버스의 lazy-load 방식 유지).
 */
import type * as THREE from 'three';

/** 축 색 — 내비게이션 기즈모와 공유하는 single source of truth. */
export const AXIS_COLORS = {
  x: '#eb5a6a',
  y: '#8bcf3f',
  z: '#3b82f6',
} as const;

/** 호버/드래그 중인 핸들 색(three 기본 노랑 대신 앰버). */
export const AXIS_ACTIVE_COLOR = '#ffc53d';

/** 중심(전 축) 핸들 색. */
const CENTER_COLOR = '#e8edf5';

/** 회전 모드의 화면 평면 링(카메라 축) 색. */
const SCREEN_RING_COLOR = '#94a3b8';

type Vec3 = [number, number, number];
type Axis = 'X' | 'Y' | 'Z';
type Plane = 'XY' | 'YZ' | 'XZ';

/** +Y 를 각 축의 양/음 방향으로 보내는 오일러 회전. */
const AXIS_EULER: Record<Axis, Vec3> = {
  X: [0, 0, -Math.PI / 2],
  Y: [0, 0, 0],
  Z: [Math.PI / 2, 0, 0],
};
const AXIS_EULER_NEGATIVE: Record<Axis, Vec3> = {
  X: [0, 0, Math.PI / 2],
  Y: [Math.PI, 0, 0],
  Z: [-Math.PI / 2, 0, 0],
};

/** 평면 핸들을 이루는 두 축과, 색을 빌려오는 법선 축(three 기본 규칙). */
const PLANES: Record<Plane, {axes: [Axis, Axis]; normal: Axis; euler: Vec3}> = {
  XY: {axes: ['X', 'Y'], normal: 'Z', euler: [0, 0, 0]},
  YZ: {axes: ['Y', 'Z'], normal: 'X', euler: [0, Math.PI / 2, 0]},
  XZ: {axes: ['X', 'Z'], normal: 'Y', euler: [-Math.PI / 2, 0, 0]},
};

// 기즈모 로컬 단위(축 길이 0.5 기준) 치수. picker 를 그대로 두므로 히트 영역
// 밖으로 삐져나가지 않는 범위 안에서만 조정한다.
const SHAFT_RADIUS = 0.0075;
const SHAFT_SEGMENTS = 16;
const SHAFT_START = 0.13;
const SHAFT_END = 0.48;
const ARROW_RADIUS = 0.034;
const ARROW_LENGTH = 0.13;
const ARROW_BASE = 0.47;
const CENTER_RADIUS = 0.042;
const CENTER_BOX_SIZE = 0.07;
const SCALE_HANDLE_SIZE = 0.062;
const SCALE_HANDLE_CENTER = 0.52;
const PLANE_CENTER = 0.18;
const PLANE_HALF = 0.055;
const BRACKET_RADIUS = 0.0055;
const RING_TUBE = 0.0065;
const RING_SEGMENTS = 10;
const RING_TUBULAR_SEGMENTS = 128;

/** 평면 채움 / 중심 / 화면 링 등 보조 핸들의 기본 불투명도. */
const PLANE_FILL_OPACITY = 0.28;
const CENTER_OPACITY = 0.5;
// 안쪽 자유 회전(XYZE) 링은 색 링의 배경 역할이라 더 눌러 두고, 화면 평면
// 회전(E) 링만 조금 또렷하게 둔다.
const SCREEN_RING_OPACITY = 0.14;
const EYE_RING_OPACITY = 0.3;

/** 스타일링에 필요한 `TransformControls` 표면(테스트에서 대체 가능). */
export interface StyleableTransformControls {
  size: number;
  getHelper(): THREE.Object3D;
  setColors?(xAxis: string, yAxis: string, zAxis: string, active: string): void;
}

/** three 내부 `TransformControlsGizmo` 중 이 모듈이 의존하는 부분. */
interface GizmoInternals extends THREE.Object3D {
  materialLib: Record<string, THREE.MeshBasicMaterial>;
  gizmo: Record<'translate' | 'rotate' | 'scale', THREE.Object3D>;
}

export interface GizmoStyleOptions {
  /** 화면 대비 기즈모 크기(three 의 `TransformControls.size`). */
  size?: number;
}

/** 헬퍼 트리에서 기즈모 노드를 찾는다(three 가 공개 API 로 노출하지 않음). */
function findGizmo(root: THREE.Object3D): GizmoInternals | null {
  let found: GizmoInternals | null = null;
  root.traverse(child => {
    if (found) return;
    const candidate = child as Partial<GizmoInternals> & {
      isTransformControlsGizmo?: boolean;
    };
    if (
      candidate.isTransformControlsGizmo &&
      candidate.materialLib &&
      candidate.gizmo
    ) {
      found = child as GizmoInternals;
    }
  });
  return found;
}

/**
 * 머티리얼 불투명도를 바꾼다. three 는 첫 렌더에서 `_opacity` 로 원본을
 * 캐시한 뒤 호버가 풀릴 때 그 값으로 되돌리므로 캐시도 같이 갱신한다.
 */
function setOpacity(material: THREE.Material, opacity: number): void {
  material.opacity = opacity;
  const cache = material as unknown as {_opacity?: number};
  if (cache._opacity !== undefined) cache._opacity = opacity;
}

/**
 * 갓 생성한 `TransformControls` 에 CVP 기즈모 스타일을 입힌다. 첫 렌더 전에
 * (attach 직후) 호출해야 색·불투명도 캐시가 새 값으로 잡힌다.
 */
export function applyGizmoStyle(
  T: typeof THREE,
  controls: StyleableTransformControls,
  options: GizmoStyleOptions = {}
): void {
  controls.setColors?.(AXIS_COLORS.x, AXIS_COLORS.y, AXIS_COLORS.z, AXIS_ACTIVE_COLOR);
  if (options.size !== undefined) controls.size = options.size;

  const gizmo = findGizmo(controls.getHelper());
  // three 가 내부 구조를 바꾸면 색만 적용하고 조용히 물러난다.
  if (!gizmo) return;

  const lib = gizmo.materialLib;
  const axisMaterial: Record<Axis, THREE.MeshBasicMaterial> = {
    X: lib.xAxis,
    Y: lib.yAxis,
    Z: lib.zAxis,
  };
  const planeMaterial: Record<Axis, THREE.MeshBasicMaterial> = {
    X: lib.xAxisTransparent,
    Y: lib.yAxisTransparent,
    Z: lib.zAxisTransparent,
  };
  for (const material of Object.values(planeMaterial)) {
    setOpacity(material, PLANE_FILL_OPACITY);
  }

  const auxMaterial = (color: string, opacity: number) =>
    new T.MeshBasicMaterial({
      color: new T.Color(color),
      opacity,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      side: T.DoubleSide,
    });
  // 평면 테두리는 축 막대와 색만 같고 머티리얼은 분리해야 한다. three 는
  // 호버 시 "이름이 축과 일치하는 핸들의 머티리얼"을 활성 색으로 칠하고 나머지
  // 핸들에서 원래 색으로 되돌리므로, 축 막대와 인스턴스를 공유하면 나중에
  // 순회되는 평면 핸들이 하이라이트를 지워 버린다.
  const planeEdgeMaterial: Record<Axis, THREE.MeshBasicMaterial> = {
    X: auxMaterial(AXIS_COLORS.x, 1),
    Y: auxMaterial(AXIS_COLORS.y, 1),
    Z: auxMaterial(AXIS_COLORS.z, 1),
  };
  const centerMaterial = auxMaterial(CENTER_COLOR, CENTER_OPACITY);
  const screenRingMaterial = auxMaterial(SCREEN_RING_COLOR, SCREEN_RING_OPACITY);
  // 화면 평면 회전(E) 링. three 기본은 노랑이라 호버 색과 겹쳤다 — 앰버는
  // 활성 상태 전용으로 남기고 중립색을 쓴다.
  const eyeRingMaterial = auxMaterial(SCREEN_RING_COLOR, EYE_RING_OPACITY);

  const scaleOne = new T.Vector3(1, 1, 1);
  /**
   * three 는 핸들의 위치/회전을 매 프레임 덮어쓰므로(카메라 추종) 변환은
   * 지오메트리에 구워 넣어야 한다.
   */
  const bake = (
    geometry: THREE.BufferGeometry,
    position: Vec3,
    euler: Vec3 = [0, 0, 0]
  ) => {
    const matrix = new T.Matrix4().compose(
      new T.Vector3(...position),
      new T.Quaternion().setFromEuler(new T.Euler(...euler)),
      scaleOne
    );
    geometry.applyMatrix4(matrix);
    return geometry;
  };

  const along = (axis: Axis, distance: number): Vec3 =>
    axis === 'X'
      ? [distance, 0, 0]
      : axis === 'Y'
        ? [0, distance, 0]
        : [0, 0, distance];

  /**
   * 중심에서 약간 띄운 매끈한 축 막대. three 기본은 양의 방향에만 막대를 두어
   * 음의 방향 핸들이 허공에 뜬 것처럼 보이므로 양쪽 모두 그린다.
   */
  const shaft = (axis: Axis, end: number, sign: 1 | -1) =>
    bake(
      new T.CylinderGeometry(
        SHAFT_RADIUS,
        SHAFT_RADIUS,
        end - SHAFT_START,
        SHAFT_SEGMENTS
      ),
      along(axis, (sign * (SHAFT_START + end)) / 2),
      AXIS_EULER[axis]
    );

  /**
   * 평면 핸들: 옅은 사각 채움 + 얇은 사각 테두리. three 기본은 채움만 있는
   * 반투명 판이라 배경이 어두우면 무슨 도형인지 읽히지 않았다.
   */
  const planeHandles = (plane: Plane) => {
    const {axes, normal, euler} = PLANES[plane];
    const at = (u: number, v: number): Vec3 =>
      plane === 'XY' ? [u, v, 0] : plane === 'YZ' ? [0, u, v] : [u, 0, v];
    const fill = bake(
      new T.PlaneGeometry(PLANE_HALF * 2, PLANE_HALF * 2),
      at(PLANE_CENTER, PLANE_CENTER),
      euler
    );
    // 사각형의 네 변. `alongU`=평면의 첫 축과 평행한 변(위/아래 변).
    const edge = (alongU: boolean, offset: 1 | -1) => {
      const [uAxis, vAxis] = axes;
      const position = alongU
        ? at(PLANE_CENTER, PLANE_CENTER + offset * PLANE_HALF)
        : at(PLANE_CENTER + offset * PLANE_HALF, PLANE_CENTER);
      return bake(
        new T.CylinderGeometry(
          BRACKET_RADIUS,
          BRACKET_RADIUS,
          PLANE_HALF * 2,
          SHAFT_SEGMENTS
        ),
        position,
        AXIS_EULER[alongU ? uAxis : vAxis]
      );
    };
    return [
      {name: plane, geometry: fill, material: planeMaterial[normal]},
      ...([true, false] as const).flatMap(alongU =>
        ([1, -1] as const).map(offset => ({
          name: plane,
          geometry: edge(alongU, offset),
          material: planeEdgeMaterial[normal],
        }))
      ),
    ];
  };

  /** 매끈한 회전 링(반원 또는 원). */
  const ring = (radius: number, arc: number, euler: Vec3) => {
    const geometry = new T.TorusGeometry(
      radius,
      RING_TUBE,
      RING_SEGMENTS,
      RING_TUBULAR_SEGMENTS,
      arc * Math.PI * 2
    );
    geometry.rotateY(Math.PI / 2);
    geometry.rotateX(Math.PI / 2);
    return bake(geometry, [0, 0, 0], euler);
  };

  interface HandleSpec {
    name: string;
    geometry: THREE.BufferGeometry;
    material: THREE.Material;
  }

  const axes: Axis[] = ['X', 'Y', 'Z'];
  const planes: Plane[] = ['XY', 'YZ', 'XZ'];

  const translate: HandleSpec[] = [
    ...axes.flatMap(axis => {
      const arrow = () => {
        const geometry = new T.ConeGeometry(ARROW_RADIUS, ARROW_LENGTH, 24);
        geometry.translate(0, ARROW_LENGTH / 2, 0);
        return geometry;
      };
      return [
        {
          name: axis,
          geometry: shaft(axis, SHAFT_END, 1),
          material: axisMaterial[axis],
        },
        {
          name: axis,
          geometry: shaft(axis, SHAFT_END, -1),
          material: axisMaterial[axis],
        },
        {
          name: axis,
          geometry: bake(arrow(), along(axis, ARROW_BASE), AXIS_EULER[axis]),
          material: axisMaterial[axis],
        },
        {
          name: axis,
          geometry: bake(arrow(), along(axis, -ARROW_BASE), AXIS_EULER_NEGATIVE[axis]),
          material: axisMaterial[axis],
        },
      ];
    }),
    {
      name: 'XYZ',
      geometry: new T.SphereGeometry(CENTER_RADIUS, 24, 16),
      material: centerMaterial,
    },
    ...planes.flatMap(planeHandles),
  ];

  const rotate: HandleSpec[] = [
    {
      name: 'XYZE',
      geometry: ring(0.5, 1, [0, Math.PI / 2, 0]),
      material: screenRingMaterial,
    },
    {name: 'X', geometry: ring(0.5, 0.5, [0, 0, 0]), material: axisMaterial.X},
    {
      name: 'Y',
      geometry: ring(0.5, 0.5, [0, 0, -Math.PI / 2]),
      material: axisMaterial.Y,
    },
    {
      name: 'Z',
      geometry: ring(0.5, 0.5, [0, Math.PI / 2, 0]),
      material: axisMaterial.Z,
    },
    {
      name: 'E',
      geometry: ring(0.75, 1, [0, Math.PI / 2, 0]),
      material: eyeRingMaterial,
    },
  ];

  const scale: HandleSpec[] = [
    ...axes.flatMap(axis => {
      const cube = () =>
        new T.BoxGeometry(SCALE_HANDLE_SIZE, SCALE_HANDLE_SIZE, SCALE_HANDLE_SIZE);
      return [
        {
          name: axis,
          geometry: shaft(axis, SCALE_HANDLE_CENTER, 1),
          material: axisMaterial[axis],
        },
        {
          name: axis,
          geometry: shaft(axis, SCALE_HANDLE_CENTER, -1),
          material: axisMaterial[axis],
        },
        {
          name: axis,
          geometry: bake(cube(), along(axis, SCALE_HANDLE_CENTER)),
          material: axisMaterial[axis],
        },
        {
          name: axis,
          geometry: bake(cube(), along(axis, -SCALE_HANDLE_CENTER)),
          material: axisMaterial[axis],
        },
      ];
    }),
    {
      name: 'XYZ',
      geometry: new T.BoxGeometry(CENTER_BOX_SIZE, CENTER_BOX_SIZE, CENTER_BOX_SIZE),
      material: centerMaterial,
    },
    ...planes.flatMap(planeHandles),
  ];

  const modes: Array<[keyof GizmoInternals['gizmo'], HandleSpec[]]> = [
    ['translate', translate],
    ['rotate', rotate],
    ['scale', scale],
  ];
  for (const [mode, specs] of modes) {
    const group = gizmo.gizmo[mode];
    for (const child of [...group.children]) {
      group.remove(child);
      const mesh = child as THREE.Mesh;
      // 머티리얼은 materialLib 공유분이므로 지오메트리만 해제한다.
      mesh.geometry?.dispose();
    }
    for (const spec of specs) {
      const mesh = new T.Mesh(spec.geometry, spec.material);
      mesh.name = spec.name;
      // three 는 기즈모를 항상 씬 위에 그린다(depthTest 없이 마지막 순서).
      mesh.renderOrder = Infinity;
      group.add(mesh);
    }
  }
}
