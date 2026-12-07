/**
 * 드래그 시작점에 고정(anchored)된 궤도 회전.
 *
 * pointermove 마다 "현재" 카메라 축을 기준으로 증분 회전을 누적하면 결과가
 * 드래그 경로에 따라 달라진다 — 포인터를 pointerdown 위치로 되돌려도 카메라는
 * 원래 자세로 돌아오지 않고 점점 더 돌아간다. 여기서는 pointerdown 시점의 카메라
 * 상태(피벗 기준 오프셋·업·화면 축)를 스냅샷해 두고, 매 이동마다 시작점 대비
 * **총** 픽셀 이동량으로 그 스냅샷에서 다시 계산한다. 결과는 (dx, dy) 만의 함수라서
 * 시작점으로 돌아오면 정확히 시작 자세가 된다.
 *
 * 회전 중심(피벗)은 궤도 타깃과 다를 수 있다. 뷰포트 드래그는 클릭한 구름 점을
 * 피벗으로 넘겨서 그 점이 화면에서 움직이지 않은 채 카메라가 그 둘레를 돈다.
 * 이때 카메라 위치·자세와 함께 궤도 타깃도 피벗 둘레로 같이(강체) 돌려서
 * OrbitControls 의 `lookAt(target)` 이 자세를 되돌리지 않는다 — 타깃은 여전히
 * 시선 축 위, 같은 거리에 남는다. 피벗을 생략하면 타깃이 피벗이라 예전 동작과 같다.
 *
 * `PointCloudCanvas` 의 뷰포트 드래그와 `ViewportGizmo` 드래그가 같이 쓴다.
 * jsdom 에는 WebGL 이 없으므로 카메라 수학은 컴포넌트 밖에 두어 실제 three 로
 * 테스트한다.
 */
import type * as THREE from 'three';

/**
 * 뷰포트 드래그 회전의 중심.
 * - `origin`: 항상 월드 원점 (0, 0, 0)
 * - `center`: 항상 구름 전체의 중심(경계 구 중심) — 기본값
 * - `view`: 화면 중앙 아래의 구름 점 (없으면 현재 궤도 타깃)
 * - `click`: 누른 지점 아래의 구름 점 (없으면 현재 궤도 타깃)
 */
export type OrbitPivotMode = 'origin' | 'center' | 'view' | 'click';

export const ORBIT_PIVOT_MODES: readonly OrbitPivotMode[] = [
  'origin',
  'center',
  'view',
  'click',
];

export const DEFAULT_ORBIT_PIVOT_MODE: OrbitPivotMode = 'center';

/** 위아래로 끝없이 도는 회전(트랙볼)의 기본값. 끄면 위·아래 끝에서 멈춘다. */
export const DEFAULT_CONTINUOUS_ROTATION = false;

export function isOrbitPivotMode(value: unknown): value is OrbitPivotMode {
  return (ORBIT_PIVOT_MODES as readonly unknown[]).includes(value);
}

/** 드래그 중 X/Y/Z 키로 잠그는 회전 축. */
export type OrbitLockAxis = 'x' | 'y' | 'z';

export const ORBIT_LOCK_AXES: readonly OrbitLockAxis[] = ['x', 'y', 'z'];

export function isOrbitLockAxis(value: unknown): value is OrbitLockAxis {
  return (ORBIT_LOCK_AXES as readonly unknown[]).includes(value);
}

/** 잠금 축의 월드 방향. */
export const ORBIT_LOCK_AXIS_VECTORS: Record<
  OrbitLockAxis,
  readonly [number, number, number]
> = {
  x: [1, 0, 0],
  y: [0, 1, 0],
  z: [0, 0, 1],
};

/** 회전에 필요한 카메라 필드만. `PerspectiveCamera`·`OrthographicCamera` 모두 만족. */
export interface OrbitDragCamera {
  position: THREE.Vector3;
  up: THREE.Vector3;
  matrix: THREE.Matrix4;
  updateMatrix(): void;
  lookAt(target: THREE.Vector3): void;
}

type ThreeCtors = Pick<typeof THREE, 'Vector3' | 'Quaternion' | 'Spherical'>;

/** OrbitControls 와 같은 감도: 뷰포트 높이만큼 드래그하면 2π. */
export function dragAngle(pixels: number, viewportHeight: number): number {
  return (2 * Math.PI * pixels) / (viewportHeight || 1);
}

/**
 * 자유(트랙볼) 회전: 시작 시점의 화면 축(오른쪽·위)을 회전축으로 쓴다. 극점
 * 클램프가 없어 업 벡터가 카메라와 함께 넘어가며, 세로 드래그가 극점에서 멈추지
 * 않는다.
 */
export class FreeOrbitDrag {
  private readonly pivot: THREE.Vector3;
  /** 피벗 → 카메라 위치. */
  private readonly offset: THREE.Vector3;
  /** 피벗 → 궤도 타깃. 피벗이 타깃이면 0. */
  private readonly targetOffset: THREE.Vector3;
  private readonly right: THREE.Vector3;
  private readonly up: THREE.Vector3;
  private readonly q: THREE.Quaternion;
  private readonly qPitch: THREE.Quaternion;
  private readonly scratch: THREE.Vector3;
  private active = false;

  constructor(three: ThreeCtors) {
    this.pivot = new three.Vector3();
    this.offset = new three.Vector3();
    this.targetOffset = new three.Vector3();
    this.right = new three.Vector3();
    this.up = new three.Vector3();
    this.q = new three.Quaternion();
    this.qPitch = new three.Quaternion();
    this.scratch = new three.Vector3();
  }

  /**
   * 드래그 시작: 현재 카메라 자세를 스냅샷한다. `pivot` 은 회전 중심(생략하면
   * `target`).
   */
  begin(camera: OrbitDragCamera, target: THREE.Vector3, pivot?: THREE.Vector3): void {
    // 렌더 사이에 여러 pointermove 가 올 수 있으니 행렬을 먼저 갱신한다.
    camera.updateMatrix();
    this.pivot.copy(pivot ?? target);
    this.offset.copy(camera.position).sub(this.pivot);
    this.targetOffset.copy(target).sub(this.pivot);
    // 행렬 열은 항상 정규직교라 극점 특이점이 없다: 0 = 오른쪽, 1 = 위.
    this.right.setFromMatrixColumn(camera.matrix, 0);
    this.up.setFromMatrixColumn(camera.matrix, 1);
    this.active = true;
  }

  /** 스냅샷이 없으면 false. `begin` 전에 `apply` 를 부르면 아무것도 하지 않는다. */
  get isActive(): boolean {
    return this.active;
  }

  end(): void {
    this.active = false;
  }

  /**
   * 시작점 대비 총 이동량(px)으로 카메라를 다시 놓는다. 같은 (dx, dy) 는 항상 같은
   * 자세를 만든다. `target` 은 피벗 둘레로 함께 돌려 제자리에서 갱신한다.
   */
  apply(
    camera: OrbitDragCamera,
    target: THREE.Vector3,
    dx: number,
    dy: number,
    viewportHeight: number
  ): boolean {
    if (!this.active) {
      return false;
    }
    const yaw = dragAngle(dx, viewportHeight);
    const pitch = dragAngle(dy, viewportHeight);
    // 피치(시작 오른쪽 축) 먼저, 그다음 요(시작 위 축).
    this.q.setFromAxisAngle(this.up, -yaw);
    this.qPitch.setFromAxisAngle(this.right, -pitch);
    this.q.multiply(this.qPitch);
    camera.up.copy(this.up).applyQuaternion(this.q);
    this.scratch.copy(this.targetOffset).applyQuaternion(this.q);
    target.copy(this.pivot).add(this.scratch);
    this.scratch.copy(this.offset).applyQuaternion(this.q);
    camera.position.copy(this.pivot).add(this.scratch);
    camera.lookAt(target);
    return true;
  }
}

/**
 * 업 고정 구면 궤도(OrbitControls 의 기본 동작): 시작 시점의 (theta, phi) 에 총
 * 이동량을 더한 뒤 극점에서 클램프한다. 증분 누적과 달리 클램프에 부딪힌 뒤
 * 되돌아와도 시작 자세로 복귀한다.
 *
 * 회전은 피벗 중심 강체 회전으로 적용한다: 먼저 시작 오른쪽 축(월드 업 × 시선)
 * 둘레로 피치(클램프 뒤 각도), 그다음 월드 업 둘레로 요. 피벗이 타깃이면 구면
 * 좌표 갱신과 같은 결과다.
 */
export class SphericalOrbitDrag {
  private readonly spherical: THREE.Spherical;
  private readonly quat: THREE.Quaternion;
  private readonly q: THREE.Quaternion;
  private readonly qPitch: THREE.Quaternion;
  private readonly worldUp: THREE.Vector3;
  private readonly pivot: THREE.Vector3;
  /** 피벗 → 카메라 위치. */
  private readonly offset: THREE.Vector3;
  /** 피벗 → 궤도 타깃. */
  private readonly targetOffset: THREE.Vector3;
  /** 시작 시점의 업 고정 오른쪽 축(월드 업 ⟂). 피치 회전축. */
  private readonly right: THREE.Vector3;
  private readonly scratch: THREE.Vector3;
  private phi0 = 0;
  private active = false;

  constructor(private readonly three: ThreeCtors) {
    this.spherical = new three.Spherical();
    this.quat = new three.Quaternion();
    this.q = new three.Quaternion();
    this.qPitch = new three.Quaternion();
    this.worldUp = new three.Vector3();
    this.pivot = new three.Vector3();
    this.offset = new three.Vector3();
    this.targetOffset = new three.Vector3();
    this.right = new three.Vector3();
    this.scratch = new three.Vector3();
  }

  /**
   * 드래그 시작: 월드 업 기준의 현재 극각(phi)을 스냅샷한다. `pivot` 은 회전
   * 중심(생략하면 `target`).
   */
  begin(
    camera: OrbitDragCamera,
    target: THREE.Vector3,
    worldUp: THREE.Vector3,
    pivot?: THREE.Vector3
  ): void {
    camera.updateMatrix();
    this.worldUp.copy(worldUp);
    this.pivot.copy(pivot ?? target);
    this.offset.copy(camera.position).sub(this.pivot);
    this.targetOffset.copy(target).sub(this.pivot);
    // 극각은 시선(타깃 → 카메라) 기준. 피벗이 어디든 클램프는 시선이 정한다.
    this.quat.setFromUnitVectors(worldUp, new this.three.Vector3(0, 1, 0));
    this.scratch.copy(camera.position).sub(target).applyQuaternion(this.quat);
    this.spherical.setFromVector3(this.scratch);
    this.phi0 = this.spherical.phi;
    // 업 고정 오른쪽 축 = 월드 업 × 시선. 극점 바로 옆(둘이 평행)이면 카메라의
    // 실제 오른쪽 축으로 대신한다.
    this.scratch.copy(camera.position).sub(target);
    this.right.crossVectors(worldUp, this.scratch);
    if (this.right.lengthSq() < 1e-18) {
      this.right.setFromMatrixColumn(camera.matrix, 0);
    }
    this.right.normalize();
    this.active = true;
  }

  get isActive(): boolean {
    return this.active;
  }

  end(): void {
    this.active = false;
  }

  apply(
    camera: OrbitDragCamera,
    target: THREE.Vector3,
    dx: number,
    dy: number,
    viewportHeight: number
  ): boolean {
    if (!this.active) {
      return false;
    }
    const EPS = 0.000001;
    const phi = Math.max(
      EPS,
      Math.min(Math.PI - EPS, this.phi0 - dragAngle(dy, viewportHeight))
    );
    // 오른쪽 축 둘레의 양의 회전은 시선을 아래로(phi 증가) 내린다.
    this.qPitch.setFromAxisAngle(this.right, phi - this.phi0);
    this.q.setFromAxisAngle(this.worldUp, -dragAngle(dx, viewportHeight));
    this.q.multiply(this.qPitch);
    camera.up.copy(this.worldUp);
    this.scratch.copy(this.targetOffset).applyQuaternion(this.q);
    target.copy(this.pivot).add(this.scratch);
    this.scratch.copy(this.offset).applyQuaternion(this.q);
    camera.position.copy(this.pivot).add(this.scratch);
    camera.lookAt(target);
    return true;
  }
}

/**
 * 커서가 화면의 한 점(피벗) 둘레를 쓸고 간 총 각도(라디안, 반시계 양수).
 *
 * 축 잠금 회전에서 화면을 마주 보는 링을 돌릴 때 쓴다. 피벗 바로 옆에서는 각도가
 * 요동치므로 `deadZone` 안의 움직임은 무시하고, ±π 경계를 넘어도 누적값이 튀지
 * 않게 증분을 감싼다.
 */
export class SweepTracker {
  private total = 0;
  private prev: number | null = null;

  constructor(
    private readonly cx: number,
    private readonly cy: number,
    private readonly deadZone = 24
  ) {}

  /** 새 커서 위치를 반영하고 누적 각도를 돌려준다. */
  update(x: number, y: number): number {
    const dx = x - this.cx;
    // 화면 y 는 아래로 자라니 뒤집어 수학 방향(반시계 양수)으로 맞춘다.
    const dy = -(y - this.cy);
    if (dx * dx + dy * dy < this.deadZone * this.deadZone) {
      return this.total;
    }
    const angle = Math.atan2(dy, dx);
    if (this.prev !== null) {
      let delta = angle - this.prev;
      if (delta > Math.PI) {
        delta -= 2 * Math.PI;
      } else if (delta <= -Math.PI) {
        delta += 2 * Math.PI;
      }
      this.total += delta;
    }
    this.prev = angle;
    return this.total;
  }

  get value(): number {
    return this.total;
  }
}

/**
 * 월드 축 하나에 잠긴 궤도 회전(드래그 중 X/Y/Z).
 *
 * 자유 회전이 만드는 회전 벡터 — 가로 이동은 화면 위 축, 세로 이동은 화면 오른쪽
 * 축 — 에 커서가 피벗 둘레를 쓸고 간 각도(화면 안쪽 축)를 더한 뒤, 잠근 축에
 * 투영한 성분만큼만 돈다. 그래서 축이 화면에 누워 있으면 직선 드래그가, 화면을
 * 마주 보면 피벗 둘레를 도는 드래그가 링을 돌린다. 피벗 중심 강체 회전이라
 * 카메라·타깃이 함께 돌고 피벗은 화면에 고정된다.
 */
export class AxisOrbitDrag {
  private readonly axis: THREE.Vector3;
  private readonly pivot: THREE.Vector3;
  private readonly offset: THREE.Vector3;
  private readonly targetOffset: THREE.Vector3;
  private readonly up: THREE.Vector3;
  private readonly q: THREE.Quaternion;
  private readonly scratch: THREE.Vector3;
  private dotRight = 0;
  private dotUp = 0;
  private dotToward = 0;
  private active = false;

  constructor(three: ThreeCtors) {
    this.axis = new three.Vector3();
    this.pivot = new three.Vector3();
    this.offset = new three.Vector3();
    this.targetOffset = new three.Vector3();
    this.up = new three.Vector3();
    this.q = new three.Quaternion();
    this.scratch = new three.Vector3();
  }

  begin(
    camera: OrbitDragCamera,
    target: THREE.Vector3,
    axis: THREE.Vector3,
    pivot?: THREE.Vector3
  ): void {
    camera.updateMatrix();
    this.axis.copy(axis).normalize();
    this.pivot.copy(pivot ?? target);
    this.offset.copy(camera.position).sub(this.pivot);
    this.targetOffset.copy(target).sub(this.pivot);
    // 행렬 열: 0 = 오른쪽, 1 = 위, 2 = 화면 밖(보는 사람 쪽).
    this.scratch.setFromMatrixColumn(camera.matrix, 0);
    this.dotRight = this.axis.dot(this.scratch);
    this.up.setFromMatrixColumn(camera.matrix, 1);
    this.dotUp = this.axis.dot(this.up);
    this.scratch.setFromMatrixColumn(camera.matrix, 2);
    this.dotToward = this.axis.dot(this.scratch);
    this.active = true;
  }

  get isActive(): boolean {
    return this.active;
  }

  end(): void {
    this.active = false;
  }

  /** 잠근 축 둘레의 총 회전각(라디안). 부호는 카메라 기준(장면은 반대로 돈다). */
  angleFor(dx: number, dy: number, sweep: number, viewportHeight: number): number {
    return -(
      dragAngle(dx, viewportHeight) * this.dotUp +
      dragAngle(dy, viewportHeight) * this.dotRight +
      sweep * this.dotToward
    );
  }

  /**
   * 시작점 대비 총 이동량(px)과 피벗 둘레 스윕 각도(라디안)로 카메라를 다시 놓는다.
   */
  apply(
    camera: OrbitDragCamera,
    target: THREE.Vector3,
    dx: number,
    dy: number,
    sweep: number,
    viewportHeight: number
  ): boolean {
    if (!this.active) {
      return false;
    }
    this.q.setFromAxisAngle(this.axis, this.angleFor(dx, dy, sweep, viewportHeight));
    camera.up.copy(this.up).applyQuaternion(this.q);
    this.scratch.copy(this.targetOffset).applyQuaternion(this.q);
    target.copy(this.pivot).add(this.scratch);
    this.scratch.copy(this.offset).applyQuaternion(this.q);
    camera.position.copy(this.pivot).add(this.scratch);
    camera.lookAt(target);
    return true;
  }
}
