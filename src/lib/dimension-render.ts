/**
 * 치수선을 three.js 씬 객체로 조립한다.
 *
 * HTML 오버레이를 쓰지 않고 선·화살촉·호·수치 텍스트를 전부 씬에 넣는 이유:
 * 도킹된 직교 미니뷰에도 그대로 보이고, `captureSnapshot()` 이 캡처하는 WebGL
 * 결과물에도 포함되기 때문이다.
 *
 * 좌표 계산은 `dimension-geometry.ts`(three.js 비의존)가 맡고, 이 모듈은 그
 * 결과를 three.js 객체로 옮기기만 한다.
 */

import {
  add,
  autoPlaneFor,
  dimensionLayout,
  formatDimension,
  rotateEuler,
  type DimensionStyle,
} from '@/lib/dimension-geometry';
import type {CuboidGeometry} from '@/types/dataset';
import type {
  DimensionGeometry,
  DimensionKind,
  DimensionPoint,
  DimensionTerminator,
  DimensionTextMode,
  DimensionUnit,
} from '@/types/dimension';

// ---------------------------------------------------------------------------
// fat-line 모듈 로딩
// ---------------------------------------------------------------------------

export interface LineModules {
  Line2: typeof import('three/addons/lines/Line2.js').Line2;
  LineGeometry: typeof import('three/addons/lines/LineGeometry.js').LineGeometry;
  LineMaterial: typeof import('three/addons/lines/LineMaterial.js').LineMaterial;
}

export type LineMaterialInstance = InstanceType<LineModules['LineMaterial']>;

let lineModulesCache: LineModules | null = null;

/**
 * `three/addons` 의 fat-line 클래스를 지연 로드한다.
 *
 * 기본 `LineBasicMaterial` 은 WebGL 에서 `linewidth` 가 무시되어 항상 1px 이라
 * 굵기를 설정할 수 없다. `Line2` 는 화면 픽셀 단위 굵기를 지원하고 자체
 * `raycast()` 도 제공해 hover 판정에도 쓸 수 있다.
 */
export async function loadLineModules(): Promise<LineModules> {
  if (lineModulesCache) return lineModulesCache;
  const [line2, lineGeometry, lineMaterial] = await Promise.all([
    import('three/addons/lines/Line2.js'),
    import('three/addons/lines/LineGeometry.js'),
    import('three/addons/lines/LineMaterial.js'),
  ]);
  lineModulesCache = {
    Line2: line2.Line2,
    LineGeometry: lineGeometry.LineGeometry,
    LineMaterial: lineMaterial.LineMaterial,
  };
  return lineModulesCache;
}

// ---------------------------------------------------------------------------
// 스타일
// ---------------------------------------------------------------------------

/** 사용자가 표시 설정에서 조절하는 렌더링 파라미터. */
export interface DimensionRenderStyle {
  /** 선 굵기(화면 픽셀). `LineMaterial` 이 화면 고정 굵기를 지원한다. */
  lineWidth: number;
  /** 텍스트 크기 배율 (클라우드 반경 비례 기준값에 곱한다). */
  textSize: number;
  /** 화살촉 크기 배율. */
  arrowSize: number;
  /** 텍스트를 평면에 눕힐지, 항상 카메라를 향하게 할지. */
  textMode: DimensionTextMode;
  /** 치수선 양 끝 종결자 모양. */
  terminator: DimensionTerminator;
  /** 포인트 클라우드에 가려지게 할지. false 면 항상 앞에 그린다. */
  depthTest: boolean;
  unit: DimensionUnit;
  precision: number;
}

export const DEFAULT_RENDER_STYLE: DimensionRenderStyle = {
  lineWidth: 2,
  textSize: 1,
  arrowSize: 1,
  textMode: 'plane',
  terminator: 'arrow',
  depthTest: false,
  unit: 'm',
  precision: 3,
};

/** 치수 하나의 표시 상태. 색상만 바꾸고 형상은 동일하다. */
export interface DimensionVisualState {
  selected?: boolean;
  hovered?: boolean;
}

/**
 * 렌더러가 실제로 필요로 하는 최소 필드.
 *
 * 서버 행({@link Dimension})과 편집 중인 항목(`EditorDimension`) 양쪽이 이 모양을
 * 만족하므로, 캔버스에 넘기기 위해 둘 사이를 변환할 필요가 없다.
 */
export interface RenderableDimension {
  id: string;
  kind: DimensionKind;
  geometry: DimensionGeometry;
  label: string | null;
  isLocked?: boolean;
  isHidden?: boolean;
}

/** 파생 자동 치수의 id 접두사. 저장되지 않으며 피킹 대상도 아니다. */
export const AUTO_DIMENSION_PREFIX = '__auto__';

/**
 * 선택된 큐보이드의 W/H/D 를 파생 치수 3개로 만든다.
 *
 * **박스를 따라다니는 치수는 이 경로가 유일하다.** 저장된 치수는 자유 좌표를
 * 가지므로 박스를 움직여도 따라오지 않는다 (제약 1). 이쪽은 매 렌더에서 박스
 * 지오메트리로부터 다시 계산되므로 항상 붙어 있다.
 */
export function cuboidAutoDimensions(geo: CuboidGeometry): RenderableDimension[] {
  const [hx, hy, hz] = [
    geo.dimensions[0] / 2,
    geo.dimensions[1] / 2,
    geo.dimensions[2] / 2,
  ];
  const corner = (sx: number, sy: number, sz: number): DimensionPoint =>
    add(geo.position, rotateEuler([sx * hx, sy * hy, sz * hz], geo.rotation));

  // 세 변을 한 꼭짓점에서 뻗어나가게 잡아 도면의 W/H/D 표기와 같은 모양을 만든다.
  const origin = corner(-1, -1, -1);
  const edges: Array<{suffix: string; end: DimensionPoint; span: number}> = [
    {suffix: 'w', end: corner(1, -1, -1), span: geo.dimensions[0]},
    {suffix: 'h', end: corner(-1, 1, -1), span: geo.dimensions[1]},
    {suffix: 'd', end: corner(-1, -1, 1), span: geo.dimensions[2]},
  ];

  return edges.map(({suffix, end, span}) => ({
    id: `${AUTO_DIMENSION_PREFIX}${suffix}`,
    kind: 'aligned' as const,
    geometry: {
      points: [origin, end],
      plane: autoPlaneFor(origin, end),
      // 박스 크기에 비례한 오프셋 — 작은 박스에서 치수선이 멀리 떨어지지 않게.
      offset: Math.max(0.05, span * 0.25),
    },
    label: null,
  }));
}

const COLOR_BASE = 0xfacc15;
const COLOR_HOVER = 0xfef08a;
const COLOR_SELECTED = 0x38bdf8;
const COLOR_LOCKED = 0x94a3b8;

function colorFor(dim: RenderableDimension, state: DimensionVisualState): number {
  if (state.selected) return COLOR_SELECTED;
  if (state.hovered) return COLOR_HOVER;
  if (dim.isLocked) return COLOR_LOCKED;
  return COLOR_BASE;
}

/**
 * 클라우드 크기에 비례한 기본 치수 크기.
 *
 * 이 캔버스에는 카메라 거리에 따라 크기를 보정하는 선례가 없고, 기존 측정 모드도
 * `cloudRadius * 0.012` 로 구를 그린다. 같은 방식을 따라 화살촉·간격·텍스트를
 * 월드 크기로 잡고 사용자 배율만 곱한다.
 */
export function styleForRadius(
  radius: number,
  render: DimensionRenderStyle
): DimensionStyle {
  const base = Math.max(0.02, radius);
  return {
    gap: base * 0.015,
    overshoot: base * 0.025,
    arrowSize: base * 0.045 * render.arrowSize,
    arrowScale: render.arrowSize,
    textSize: base * 0.06 * render.textSize,
  };
}

// ---------------------------------------------------------------------------
// 텍스트
// ---------------------------------------------------------------------------

/**
 * 2D 캔버스에 그린 수치 텍스트를 텍스처로 만든다.
 *
 * 기존 `makeLabelSprite` 는 폰트 크기가 32px 로 고정이라 크게 확대하면 흐려진다.
 * 여기서는 devicePixelRatio 를 반영한 큰 캔버스에 그려 확대에 견디게 한다.
 */
function makeTextTexture(
  THREE: typeof import('three'),
  text: string,
  color: number
): {texture: import('three').CanvasTexture; aspect: number} | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const dpr = Math.min(
    typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1,
    3
  );
  const fontPx = Math.round(64 * dpr);
  const padX = Math.round(fontPx * 0.35);
  const padY = Math.round(fontPx * 0.22);
  const font = `600 ${fontPx}px system-ui, sans-serif`;

  ctx.font = font;
  const textWidth = Math.ceil(ctx.measureText(text).width);
  canvas.width = textWidth + padX * 2;
  canvas.height = fontPx + padY * 2;
  // 캔버스 크기를 바꾸면 2D 컨텍스트가 초기화되므로 폰트를 다시 지정해야 한다.
  ctx.font = font;
  ctx.textBaseline = 'middle';

  // 포인트 클라우드 위에서도 읽히도록 어두운 반투명 판을 깔고 그 위에 글자를
  // 올린다. 판 색은 테마와 무관하게 고정 — 3D 씬 배경은 사용자가 바꿀 수 있다.
  const radius = Math.round(canvas.height * 0.18);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  roundRect(ctx, 0, 0, canvas.width, canvas.height, radius);
  ctx.fill();

  ctx.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
  ctx.fillText(text, padX, canvas.height / 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  // 확대·축소 모두에서 계단현상을 줄인다.
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return {texture, aspect: canvas.width / canvas.height};
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** 평면 정렬 텍스트가 카메라 반대편을 볼 때 뒤집기 위한 정보. */
export interface DimensionTextFacing {
  object: import('three').Object3D;
  /** 텍스트가 놓인 평면의 법선 (월드). */
  normal: [number, number, number];
  /** 정면일 때의 쿼터니언. */
  front: import('three').Quaternion;
  /** 180° 뒤집힌 쿼터니언. */
  back: import('three').Quaternion;
}

// ---------------------------------------------------------------------------
// 치수 객체 조립
// ---------------------------------------------------------------------------

export interface BuildDimensionResult {
  group: import('three').Group;
  /** 렌더 직전 `resolution` 을 갱신해야 하는 재질들. */
  materials: LineMaterialInstance[];
  /** 평면 정렬 텍스트의 뒤집기 정보 (빌보드 모드면 없음). */
  facing: DimensionTextFacing | null;
}

/**
 * 치수 하나를 그리는 three.js 그룹을 만든다.
 *
 * 그룹과 모든 자식에 `userData.dimensionId` 를 심어 레이캐스팅 결과에서 어떤
 * 치수인지 역참조할 수 있게 한다.
 */
export function buildDimensionObject(
  THREE: typeof import('three'),
  lines: LineModules,
  dim: RenderableDimension,
  opts: {
    radius: number;
    render?: DimensionRenderStyle;
    state?: DimensionVisualState;
  }
): BuildDimensionResult {
  const render = opts.render ?? DEFAULT_RENDER_STYLE;
  const state = opts.state ?? {};
  const style = styleForRadius(opts.radius, render);
  const layout = dimensionLayout(dim.kind, dim.geometry, style);
  const color = colorFor(dim, state);

  const group = new THREE.Group();
  group.userData.dimensionId = dim.id;
  const materials: LineMaterialInstance[] = [];

  const addLine = (points: Array<readonly [number, number, number]>, opacity = 1) => {
    if (points.length < 2) return;
    const positions: number[] = [];
    for (const p of points) positions.push(p[0], p[1], p[2]);
    const geometry = new lines.LineGeometry();
    geometry.setPositions(positions);
    const material = new lines.LineMaterial({
      color,
      linewidth: render.lineWidth,
      transparent: true,
      opacity,
      depthTest: render.depthTest,
      // 깊이 기록을 끄면 반투명 선끼리 서로를 가리지 않는다.
      depthWrite: false,
    });
    const line = new lines.Line2(geometry, material);
    line.computeLineDistances();
    line.userData.dimensionId = dim.id;
    materials.push(material);
    group.add(line);
  };

  // 연장선 — 본선보다 옅게 그려 측정 대상과 구분한다.
  for (const [start, end] of layout.extensionLines) {
    addLine([start, end], 0.65);
  }

  // 치수선 본체 (각도는 호).
  if (dim.kind === 'angle' && layout.arcPoints.length >= 2) {
    addLine(layout.arcPoints);
  } else {
    addLine([layout.dimStart, layout.dimEnd]);
  }

  // 종결자.
  const terminatorAt = (
    position: readonly [number, number, number],
    direction: readonly [number, number, number]
  ) => {
    const dir = new THREE.Vector3(direction[0], direction[1], direction[2]);
    if (dir.lengthSq() < 1e-12) return;
    dir.normalize();
    // 짧은 치수선에서 양 끝 화살촉이 서로를 관통하지 않도록 레이아웃이 줄여 놓은
    // 길이를 쓴다 (`style.arrowSize` 가 아니라).
    const arrowSize = layout.arrowSize;
    if (arrowSize < 1e-12) return;

    if (render.terminator === 'tick') {
      // 건축식 사선: 치수선을 45° 로 가로지르는 짧은 선.
      const perp = new THREE.Vector3(
        layout.offsetDirection[0],
        layout.offsetDirection[1],
        layout.offsetDirection[2]
      );
      const half = arrowSize * 0.5;
      const a = new THREE.Vector3(position[0], position[1], position[2])
        .addScaledVector(dir, half)
        .addScaledVector(perp, half);
      const b = new THREE.Vector3(position[0], position[1], position[2])
        .addScaledVector(dir, -half)
        .addScaledVector(perp, -half);
      addLine([
        [a.x, a.y, a.z],
        [b.x, b.y, b.z],
      ]);
      return;
    }

    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(arrowSize * 0.32, arrowSize, 12),
      new THREE.MeshBasicMaterial({
        color,
        depthTest: render.depthTest,
        depthWrite: false,
        transparent: true,
      })
    );
    // ConeGeometry 는 +Y 를 향하므로 치수선 방향으로 회전시킨다.
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    // 꼭짓점이 측정점에 닿도록 원뿔 몸통 절반만큼 뒤로 물린다.
    cone.position
      .set(position[0], position[1], position[2])
      .addScaledVector(dir, -arrowSize * 0.5);
    cone.userData.dimensionId = dim.id;
    group.add(cone);
  };

  terminatorAt(layout.dimStart, layout.arrowDirections[0]);
  terminatorAt(layout.dimEnd, layout.arrowDirections[1]);

  // 수치 텍스트.
  const label = formatDimension(dim.kind, dim.geometry, {
    label: dim.label,
    unit: render.unit,
    precision: render.precision,
  });
  const made = makeTextTexture(THREE, label, color);
  let facing: DimensionTextFacing | null = null;

  if (made) {
    const height = style.textSize;
    const width = height * made.aspect;
    const position = new THREE.Vector3(
      layout.textPosition[0],
      layout.textPosition[1],
      layout.textPosition[2]
    );

    if (render.textMode === 'billboard') {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: made.texture,
          transparent: true,
          depthTest: render.depthTest,
          depthWrite: false,
        })
      );
      sprite.scale.set(width, height, 1);
      sprite.position.copy(position);
      sprite.userData.dimensionId = dim.id;
      group.add(sprite);
    } else {
      // 평면 정렬: 치수선 방향을 텍스트의 가로축, 오프셋 방향을 세로축으로 삼아
      // 치수선이 놓인 평면에 텍스트를 눕힌다 (CAD 도면과 같은 배치).
      const right = new THREE.Vector3(
        layout.dimDirection[0],
        layout.dimDirection[1],
        layout.dimDirection[2]
      );
      const up = new THREE.Vector3(
        layout.offsetDirection[0],
        layout.offsetDirection[1],
        layout.offsetDirection[2]
      );
      if (right.lengthSq() < 1e-12) right.set(1, 0, 0);
      if (up.lengthSq() < 1e-12) up.set(0, 1, 0);
      right.normalize();
      up.normalize();
      const normal = new THREE.Vector3().crossVectors(right, up).normalize();
      // right 와 up 이 직교하지 않을 수 있으므로 up 을 다시 세운다.
      up.crossVectors(normal, right).normalize();

      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(width, height),
        new THREE.MeshBasicMaterial({
          map: made.texture,
          transparent: true,
          depthTest: render.depthTest,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      mesh.position.copy(position);
      const front = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(right, up, normal)
      );
      // 뒤에서 보면 거울상이 되므로, 카메라가 평면 뒤쪽일 때 쓸 180° 회전본을
      // 미리 만들어 둔다 (프레임마다 둘 중 하나를 고른다).
      const back = front
        .clone()
        .multiply(
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI)
        );
      mesh.quaternion.copy(front);
      mesh.userData.dimensionId = dim.id;
      group.add(mesh);

      facing = {
        object: mesh,
        normal: [normal.x, normal.y, normal.z],
        front,
        back,
      };
    }
  }

  return {group, materials, facing};
}

/**
 * 평면 정렬 텍스트가 항상 읽히도록 카메라 쪽을 향하게 뒤집는다.
 * 렌더 프레임마다 호출한다 — 치수 개수가 많지 않아 비용이 작다.
 */
export function updateTextFacing(
  facings: readonly DimensionTextFacing[],
  cameraPosition: {x: number; y: number; z: number}
): void {
  for (const f of facings) {
    const p = f.object.position;
    const toCamera =
      (cameraPosition.x - p.x) * f.normal[0] +
      (cameraPosition.y - p.y) * f.normal[1] +
      (cameraPosition.z - p.z) * f.normal[2];
    f.object.quaternion.copy(toCamera >= 0 ? f.front : f.back);
  }
}

/**
 * 치수 그룹의 자식을 모두 떼어내고 GPU 자원을 해제한다.
 *
 * 캔버스의 공용 `clearGroup` 은 최상위 자식의 geometry/material 만 dispose 하는데,
 * 치수는 치수당 하나의 하위 `Group` 을 이루므로 그 방식으로는 내부의 선·원뿔·
 * 텍스트가 남는다. 특히 텍스트는 치수마다 `CanvasTexture` 를 새로 만들기 때문에,
 * 재빌드가 잦은 hover/선택 변경에서 누수가 눈에 띄게 쌓인다.
 */
export function clearDimensionGroup(group: import('three').Group): void {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    child.traverse(obj => {
      const o = obj as unknown as {
        geometry?: {dispose?: () => void};
        material?: {dispose?: () => void; map?: {dispose?: () => void} | null};
      };
      o.geometry?.dispose?.();
      if (o.material) {
        o.material.map?.dispose?.();
        o.material.dispose?.();
      }
    });
  }
}

/**
 * `LineMaterial` 은 `resolution` 유니폼이 뷰포트 크기와 맞아야 선이 정상
 * 렌더된다. 이 캔버스는 메인 뷰와 직교 미니뷰 3개가 각자 renderer 를 쓰므로,
 * 각 뷰를 그리기 직전에 그 뷰의 크기로 갱신해야 한다.
 */
export function setLineResolution(
  materials: Iterable<LineMaterialInstance>,
  width: number,
  height: number
): void {
  for (const m of materials) {
    m.resolution.set(Math.max(1, width), Math.max(1, height));
  }
}
