import * as THREE from 'three';
import {describe, it, expect} from 'vitest';

import {
  AxisOrbitDrag,
  FreeOrbitDrag,
  SphericalOrbitDrag,
  SweepTracker,
  dragAngle,
} from '@/lib/orbit-drag';

const H = 600;

function makeCamera() {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(3, 2, 5);
  camera.up.set(0, 0, 1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrix();
  // 업 힌트(0,0,1)가 아닌 실제 화면 위 축으로 맞춘다 — 드래그가 이 값을 돌린다.
  camera.up.setFromMatrixColumn(camera.matrix, 1);
  return camera;
}

function snapshot(camera: THREE.PerspectiveCamera) {
  camera.updateMatrix();
  return {
    position: camera.position.toArray(),
    up: camera.up.toArray(),
    quaternion: camera.quaternion.toArray(),
  };
}

function expectClose(a: number[], b: number[]) {
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));
}

describe('dragAngle', () => {
  it('뷰포트 높이만큼 드래그하면 2π', () => {
    expect(dragAngle(H, H)).toBeCloseTo(2 * Math.PI);
    expect(dragAngle(0, H)).toBe(0);
  });

  it('높이 0 은 1 로 취급해 NaN 을 내지 않는다', () => {
    expect(Number.isFinite(dragAngle(10, 0))).toBe(true);
  });
});

describe('FreeOrbitDrag', () => {
  it('begin 전에는 아무것도 하지 않는다', () => {
    const camera = makeCamera();
    const before = snapshot(camera);
    const drag = new FreeOrbitDrag(THREE);
    expect(drag.isActive).toBe(false);
    expect(drag.apply(camera, new THREE.Vector3(), 50, 20, H)).toBe(false);
    expectClose(camera.position.toArray(), before.position);
  });

  it('총 이동량이 0 으로 돌아오면 시작 자세로 복귀한다', () => {
    const camera = makeCamera();
    const target = new THREE.Vector3(0, 0, 0);
    const before = snapshot(camera);
    const drag = new FreeOrbitDrag(THREE);
    drag.begin(camera, target);
    // 경로를 크게 돌아서 시작점으로 돌아온다.
    for (const [dx, dy] of [
      [120, 0],
      [120, 90],
      [-40, 200],
      [-300, 50],
      [0, 0],
    ]) {
      expect(drag.apply(camera, target, dx, dy, H)).toBe(true);
    }
    const after = snapshot(camera);
    expectClose(after.position, before.position);
    expectClose(after.up, before.up);
    // q 와 -q 는 같은 회전이다.
    const dot = after.quaternion.reduce(
      (acc, v, i) => acc + v * before.quaternion[i],
      0
    );
    expect(Math.abs(dot)).toBeCloseTo(1, 6);
  });

  it('같은 (dx, dy) 는 경로와 무관하게 같은 자세다', () => {
    const target = new THREE.Vector3(0, 0, 0);
    const a = makeCamera();
    const dragA = new FreeOrbitDrag(THREE);
    dragA.begin(a, target);
    dragA.apply(a, target, 80, 40, H);

    const b = makeCamera();
    const dragB = new FreeOrbitDrag(THREE);
    dragB.begin(b, target);
    dragB.apply(b, target, -200, 300, H);
    dragB.apply(b, target, 10, -500, H);
    dragB.apply(b, target, 80, 40, H);

    expectClose(snapshot(b).position, snapshot(a).position);
    expectClose(snapshot(b).up, snapshot(a).up);
  });

  it('궤도 반지름과 타깃 응시를 유지하고 실제로 회전한다', () => {
    const camera = makeCamera();
    const target = new THREE.Vector3(1, -1, 0.5);
    const radius = camera.position.distanceTo(target);
    const drag = new FreeOrbitDrag(THREE);
    drag.begin(camera, target);
    const before = camera.position.clone();
    drag.apply(camera, target, 150, -60, H);
    expect(camera.position.distanceTo(target)).toBeCloseTo(radius, 6);
    expect(camera.position.distanceTo(before)).toBeGreaterThan(0.1);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const toTarget = target.clone().sub(camera.position).normalize();
    expect(forward.dot(toTarget)).toBeCloseTo(1, 6);
  });

  it('세로 드래그가 극점을 넘어 계속 돈다 (업 벡터가 뒤집힌다)', () => {
    const camera = makeCamera();
    const target = new THREE.Vector3();
    const drag = new FreeOrbitDrag(THREE);
    drag.begin(camera, target);
    // 반 바퀴: 카메라가 타깃 반대편으로 넘어가고 업이 반전된다.
    drag.apply(camera, target, 0, H / 2, H);
    const before = makeCamera();
    expectClose(camera.position.toArray(), before.position.clone().negate().toArray());
    expect(camera.up.dot(before.up)).toBeLessThan(0);
  });

  it('end 후에는 apply 가 무시된다', () => {
    const camera = makeCamera();
    const target = new THREE.Vector3();
    const drag = new FreeOrbitDrag(THREE);
    drag.begin(camera, target);
    drag.end();
    expect(drag.isActive).toBe(false);
    expect(drag.apply(camera, target, 10, 10, H)).toBe(false);
  });
});

describe('SphericalOrbitDrag', () => {
  const zUp = new THREE.Vector3(0, 0, 1);

  it('총 이동량이 0 으로 돌아오면 시작 자세로 복귀한다 (클램프에 닿은 뒤에도)', () => {
    const camera = makeCamera();
    const target = new THREE.Vector3();
    const before = snapshot(camera);
    const drag = new SphericalOrbitDrag(THREE);
    drag.begin(camera, target, zUp);
    // 세로로 극점 너머까지 밀었다가 되돌아온다.
    drag.apply(camera, target, 30, 2 * H, H);
    drag.apply(camera, target, -70, -2 * H, H);
    drag.apply(camera, target, 0, 0, H);
    const after = snapshot(camera);
    expectClose(after.position, before.position);
    // 업 고정 모드는 카메라 업을 월드 업으로 되돌린다.
    expectClose(after.up, zUp.toArray());
  });

  it('업 축을 고정하고 극점에서 멈춘다', () => {
    const camera = makeCamera();
    const target = new THREE.Vector3();
    const drag = new SphericalOrbitDrag(THREE);
    drag.begin(camera, target, zUp);
    drag.apply(camera, target, 0, 5 * H, H);
    expectClose(camera.up.toArray(), [0, 0, 1]);
    // 극점 클램프: 카메라가 +Z 축 위(타깃 바로 위)에 거의 붙는다.
    const dir = camera.position.clone().normalize();
    expect(Math.abs(dir.z)).toBeGreaterThan(0.999);
  });

  it('가로 드래그는 업 축을 중심으로 돈다', () => {
    const camera = makeCamera();
    const target = new THREE.Vector3();
    const drag = new SphericalOrbitDrag(THREE);
    drag.begin(camera, target, zUp);
    const z0 = camera.position.z;
    const r0 = camera.position.length();
    drag.apply(camera, target, H / 4, 0, H);
    expect(camera.position.z).toBeCloseTo(z0, 6);
    expect(camera.position.length()).toBeCloseTo(r0, 6);
  });
});

describe('피벗 중심 회전', () => {
  const zUp = new THREE.Vector3(0, 0, 1);

  /** 월드 점의 NDC 좌표 (카메라 행렬 갱신 포함). */
  function projectNdc(camera: THREE.PerspectiveCamera, p: THREE.Vector3) {
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();
    return p.clone().project(camera).toArray();
  }

  function lookDirection(camera: THREE.PerspectiveCamera) {
    return new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  }

  it('FreeOrbitDrag: 클릭한 점은 화면에서 움직이지 않고 타깃은 시선 축 위에 남는다', () => {
    const camera = makeCamera();
    const target = new THREE.Vector3(0, 0, 0);
    const pivot = new THREE.Vector3(1.2, -0.4, 0.7);
    const dist0 = camera.position.distanceTo(target);
    const ndcBefore = projectNdc(camera, pivot);
    const drag = new FreeOrbitDrag(THREE);
    drag.begin(camera, target, pivot);
    drag.apply(camera, target, 140, -70, H);
    // 피벗은 제자리.
    expectClose(projectNdc(camera, pivot), ndcBefore);
    // 타깃이 같이 돌아서 시선 축 위, 같은 거리에 있다.
    expect(camera.position.distanceTo(target)).toBeCloseTo(dist0, 6);
    const toTarget = target.clone().sub(camera.position).normalize();
    expect(lookDirection(camera).dot(toTarget)).toBeCloseTo(1, 6);
    // 피벗까지 거리도 보존된다 (강체 회전).
    expect(camera.position.distanceTo(pivot)).toBeCloseTo(
      makeCamera().position.distanceTo(pivot),
      6
    );
  });

  it('FreeOrbitDrag: 총 이동량이 0 으로 돌아오면 카메라와 타깃 모두 복귀한다', () => {
    const camera = makeCamera();
    const target = new THREE.Vector3(0.3, 0.1, -0.2);
    const target0 = target.clone();
    const before = snapshot(camera);
    const drag = new FreeOrbitDrag(THREE);
    drag.begin(camera, target, new THREE.Vector3(2, 2, 2));
    drag.apply(camera, target, 200, -90, H);
    drag.apply(camera, target, -50, 400, H);
    drag.apply(camera, target, 0, 0, H);
    expectClose(snapshot(camera).position, before.position);
    expectClose(target.toArray(), target0.toArray());
  });

  it('FreeOrbitDrag: 피벗을 생략하면 타깃이 피벗이라 타깃이 변하지 않는다', () => {
    const camera = makeCamera();
    const target = new THREE.Vector3(1, -1, 0.5);
    const target0 = target.clone();
    const drag = new FreeOrbitDrag(THREE);
    drag.begin(camera, target);
    drag.apply(camera, target, 90, 30, H);
    expectClose(target.toArray(), target0.toArray());
  });

  it('SphericalOrbitDrag: 클릭한 점은 제자리, 업은 월드 업, 극점 클램프는 시선 기준', () => {
    const camera = makeCamera();
    const target = new THREE.Vector3(0, 0, 0);
    const pivot = new THREE.Vector3(-0.8, 1.1, 0.2);
    const ndcBefore = projectNdc(camera, pivot);
    const dist0 = camera.position.distanceTo(target);
    const drag = new SphericalOrbitDrag(THREE);
    drag.begin(camera, target, zUp, pivot);
    drag.apply(camera, target, 120, 45, H);
    expectClose(projectNdc(camera, pivot), ndcBefore);
    expectClose(camera.up.toArray(), [0, 0, 1]);
    expect(camera.position.distanceTo(target)).toBeCloseTo(dist0, 6);
    const toTarget = target.clone().sub(camera.position).normalize();
    expect(lookDirection(camera).dot(toTarget)).toBeCloseTo(1, 6);
    // 세로로 극점 너머까지 밀어도 시선은 업 축에 붙어서 멈춘다.
    drag.apply(camera, target, 120, 5 * H, H);
    const dir = camera.position.clone().sub(target).normalize();
    expect(Math.abs(dir.z)).toBeGreaterThan(0.999);
  });

  it('SphericalOrbitDrag: 피벗이 타깃이면 구면 좌표 갱신과 같다', () => {
    const target = new THREE.Vector3();
    const a = makeCamera();
    const dragA = new SphericalOrbitDrag(THREE);
    dragA.begin(a, target, zUp);
    dragA.apply(a, target, 75, -40, H);
    // 같은 이동량을 구면 좌표로 직접 계산한다.
    const b = makeCamera();
    const sph = new THREE.Spherical();
    const quat = new THREE.Quaternion().setFromUnitVectors(
      zUp,
      new THREE.Vector3(0, 1, 0)
    );
    const off = b.position.clone().applyQuaternion(quat);
    sph.setFromVector3(off);
    sph.theta -= dragAngle(75, H);
    sph.phi -= dragAngle(-40, H);
    off.setFromSpherical(sph).applyQuaternion(quat.clone().invert());
    expectClose(a.position.toArray(), off.toArray());
    expectClose(target.toArray(), [0, 0, 0]);
  });
});

describe('SweepTracker', () => {
  it('데드존 안의 움직임은 무시하고, 벗어나면 피벗 둘레 각도를 누적한다', () => {
    const s = new SweepTracker(100, 100, 24);
    expect(s.update(105, 103)).toBe(0);
    // 오른쪽(0) 에서 시작해 위(화면 y 감소 = 반시계)로 90°.
    expect(s.update(200, 100)).toBe(0);
    expect(s.update(100, 0)).toBeCloseTo(Math.PI / 2, 6);
    expect(s.update(0, 100)).toBeCloseTo(Math.PI, 6);
  });

  it('±π 경계를 넘어도 누적값이 튀지 않는다', () => {
    const s = new SweepTracker(0, 0, 10);
    s.update(-100, 1); // 각도 ≈ -π + 0.01 (화면 y 아래 = 수학 음수)
    s.update(-100, -1); // 각도 ≈ +π - 0.01: 실제 이동은 시계 방향 0.02
    expect(s.value).toBeCloseTo(-0.02, 3);
    expect(Math.abs(s.value)).toBeLessThan(0.1);
  });
});

describe('AxisOrbitDrag', () => {
  function makeUpCamera() {
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(4, -6, 3);
    camera.up.set(0, 0, 1);
    camera.lookAt(0, 0, 0);
    camera.updateMatrix();
    camera.up.setFromMatrixColumn(camera.matrix, 1);
    return camera;
  }

  it('잠근 축과 나란한 성분은 그대로고, 축 둘레로만 돈다', () => {
    const camera = makeUpCamera();
    const target = new THREE.Vector3();
    const pivot = new THREE.Vector3(1, 1, 0.5);
    const z = new THREE.Vector3(0, 0, 1);
    const drag = new AxisOrbitDrag(THREE);
    drag.begin(camera, target, z, pivot);
    const before = camera.position.clone();
    drag.apply(camera, target, 150, 60, 0, H);
    // Z 잠금: 피벗 기준 높이 차와 수평 거리가 보존된다.
    expect(camera.position.z - pivot.z).toBeCloseTo(before.z - pivot.z, 6);
    const r = (p: THREE.Vector3) => Math.hypot(p.x - pivot.x, p.y - pivot.y);
    expect(r(camera.position)).toBeCloseTo(r(before), 6);
    expect(camera.position.distanceTo(before)).toBeGreaterThan(0.1);
    // 타깃도 함께 돌아 시선 축 위에 남는다.
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    expect(forward.dot(target.clone().sub(camera.position).normalize())).toBeCloseTo(
      1,
      6
    );
  });

  it('축이 화면 위 축과 나란하면 가로 드래그가 자유 회전의 요와 같다', () => {
    const target = new THREE.Vector3();
    // 수평으로 바라보는 카메라: 화면 위 축 = +Z.
    const a = new THREE.PerspectiveCamera();
    a.position.set(0, -5, 0);
    a.up.set(0, 0, 1);
    a.lookAt(0, 0, 0);
    const b = a.clone();
    const axisDrag = new AxisOrbitDrag(THREE);
    axisDrag.begin(a, target, new THREE.Vector3(0, 0, 1));
    axisDrag.apply(a, target, 90, 0, 0, H);
    const free = new FreeOrbitDrag(THREE);
    free.begin(b, target);
    free.apply(b, target, 90, 0, H);
    expectClose(a.position.toArray(), b.position.toArray());
    // 세로 드래그는 이 축에 기여하지 않는다.
    const c = a.clone();
    axisDrag.apply(c, target, 90, 500, 0, H);
    expectClose(c.position.toArray(), a.position.toArray());
  });

  it('축이 화면을 마주 보면 피벗 둘레 스윕이 회전을 만든다', () => {
    const target = new THREE.Vector3();
    // 위에서 내려다보는 카메라: 화면 안쪽 축 = +Z.
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 0, 5);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    const drag = new AxisOrbitDrag(THREE);
    drag.begin(camera, target, new THREE.Vector3(0, 0, 1));
    // 직선 드래그만으로는 돌지 않는다.
    expect(drag.angleFor(200, 200, 0, H)).toBeCloseTo(0, 6);
    // 반시계 스윕 → 카메라는 시계 방향(장면이 커서를 따라 반시계로 보인다).
    expect(drag.angleFor(0, 0, Math.PI / 4, H)).toBeCloseTo(-Math.PI / 4, 6);
    drag.apply(camera, target, 0, 0, Math.PI / 2, H);
    expect(camera.position.z).toBeCloseTo(5, 6);
    expect(camera.up.x).toBeCloseTo(1, 6);
  });
});
