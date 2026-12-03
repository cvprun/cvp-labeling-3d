import * as THREE from 'three';
import {TransformControls} from 'three/addons/controls/TransformControls.js';
import {describe, it, expect} from 'vitest';

import {
  applyGizmoStyle,
  AXIS_ACTIVE_COLOR,
  AXIS_COLORS,
} from '@/lib/transform-gizmo-style';

/** three 가 매 프레임 덮어쓰는 핸들 이름 집합(그 밖의 이름은 갱신에서 누락된다). */
const KNOWN_NAMES = new Set(['X', 'Y', 'Z', 'XY', 'YZ', 'XZ', 'XYZ', 'E', 'XYZE']);

interface GizmoNode extends THREE.Object3D {
  materialLib: Record<string, THREE.MeshBasicMaterial>;
  gizmo: Record<'translate' | 'rotate' | 'scale', THREE.Object3D>;
}

function makeControls() {
  const camera = new THREE.PerspectiveCamera();
  const controls = new TransformControls(camera, document.createElement('div'));
  let gizmo: GizmoNode | null = null;
  controls.getHelper().traverse(child => {
    if (
      (child as GizmoNode & {isTransformControlsGizmo?: boolean})
        .isTransformControlsGizmo
    ) {
      gizmo = child as GizmoNode;
    }
  });
  if (!gizmo) throw new Error('gizmo node not found');
  return {controls, gizmo: gizmo as GizmoNode};
}

describe('applyGizmoStyle', () => {
  it('축 색을 내비게이션 기즈모와 같은 팔레트로 바꾼다', () => {
    const {controls, gizmo} = makeControls();
    applyGizmoStyle(THREE, controls);

    expect(`#${gizmo.materialLib.xAxis.color.getHexString()}`).toBe(AXIS_COLORS.x);
    expect(`#${gizmo.materialLib.yAxis.color.getHexString()}`).toBe(AXIS_COLORS.y);
    expect(`#${gizmo.materialLib.zAxis.color.getHexString()}`).toBe(AXIS_COLORS.z);
    expect(`#${gizmo.materialLib.active.color.getHexString()}`).toBe(AXIS_ACTIVE_COLOR);
  });

  it('size 옵션을 컨트롤에 전달한다', () => {
    const {controls} = makeControls();
    applyGizmoStyle(THREE, controls, {size: 0.72});
    expect(controls.size).toBe(0.72);
  });

  it('세 모드의 핸들을 three 가 아는 이름으로만 다시 만든다', () => {
    const {controls, gizmo} = makeControls();
    applyGizmoStyle(THREE, controls);

    for (const mode of ['translate', 'rotate', 'scale'] as const) {
      const children = gizmo.gizmo[mode].children;
      expect(children.length).toBeGreaterThan(0);
      for (const child of children) {
        expect(KNOWN_NAMES.has(child.name)).toBe(true);
        // 변환은 지오메트리에 구워 넣어야 한다 — 오브젝트 변환은 매 프레임
        // 카메라 추종 값으로 덮어써지기 때문.
        expect(child.position.toArray()).toEqual([0, 0, 0]);
        expect(child.quaternion.toArray()).toEqual([0, 0, 0, 1]);
        expect(child.renderOrder).toBe(Infinity);
      }
    }
    const names = gizmo.gizmo.translate.children.map(c => c.name);
    expect(names).toContain('XYZ');
    expect(names).toContain('XY');
    expect(names).toContain('YZ');
    expect(names).toContain('XZ');
  });

  it('회전 링을 각지지 않은 단면으로 다시 만든다', () => {
    const {controls, gizmo} = makeControls();
    applyGizmoStyle(THREE, controls);

    const ring = gizmo.gizmo.rotate.children.find(c => c.name === 'X') as THREE.Mesh;
    const params = (ring.geometry as THREE.TorusGeometry).parameters;
    // three 기본값은 radialSegments 3 (삼각 단면).
    expect(params.radialSegments).toBeGreaterThan(3);
    expect(params.tubularSegments).toBeGreaterThanOrEqual(64);
  });

  it('평면 핸들 채움을 옅게 낮춘다', () => {
    const {controls, gizmo} = makeControls();
    applyGizmoStyle(THREE, controls);

    // three 기본 0.5 → 더 옅게. 핸들 자체는 테두리(불투명 축 색)로 읽힌다.
    expect(gizmo.materialLib.zAxisTransparent.opacity).toBeLessThan(0.5);
  });

  it('평면 테두리와 축 막대가 머티리얼 인스턴스를 공유하지 않는다', () => {
    // 공유하면 three 의 하이라이트 루프에서 나중에 순회되는 평면 핸들이 축
    // 하이라이트를 원래 색으로 되돌려 호버 표시가 사라진다.
    const {controls, gizmo} = makeControls();
    applyGizmoStyle(THREE, controls);

    const materialOf = (name: string) =>
      (gizmo.gizmo.translate.children.find(c => c.name === name) as THREE.Mesh)
        .material;
    const axisMaterials = new Set(['X', 'Y', 'Z'].map(materialOf));
    for (const plane of ['XY', 'YZ', 'XZ']) {
      const planeMaterials = gizmo.gizmo.translate.children
        .filter(c => c.name === plane)
        .map(c => (c as THREE.Mesh).material);
      for (const material of planeMaterials) {
        expect(axisMaterials.has(material)).toBe(false);
      }
    }
  });

  it('내부 구조를 못 찾아도 색만 적용하고 넘어간다', () => {
    const empty = new THREE.Object3D();
    let colors: string[] = [];
    const stub = {
      size: 1,
      getHelper: () => empty,
      setColors: (x: string, y: string, z: string, active: string) => {
        colors = [x, y, z, active];
      },
    };
    expect(() => applyGizmoStyle(THREE, stub)).not.toThrow();
    expect(colors).toEqual([
      AXIS_COLORS.x,
      AXIS_COLORS.y,
      AXIS_COLORS.z,
      AXIS_ACTIVE_COLOR,
    ]);
  });
});
