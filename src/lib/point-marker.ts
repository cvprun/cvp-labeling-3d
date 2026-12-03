/**
 * 3D 라벨링 캔버스의 포인트 프리뷰 · 스냅 마커.
 *
 * 조명 없는 `MeshBasicMaterial` 구는 어느 각도에서 봐도 단색 원판으로 렌더되어
 * 포인트 클라우드 위에서 뭉개져 보인다. 여기서는 2D 캔버스에 그린 레티클
 * (글로우 + 링 + 코어) 텍스처를 항상 카메라를 향하는 `Sprite` 로 렌더링해,
 * 배경·시점과 무관하게 또렷하고 정돈된 마커를 만든다.
 *
 * 텍스처는 (변형, 색) 조합별로 모듈 캐시에 재사용된다 — 캔버스 쪽 `clearGroup`
 * 은 material 만 dispose 하고 texture map 은 건드리지 않으므로 안전하다.
 */

type ThreeModule = typeof import('three');

/**
 * - `reticle`: 다음 클릭이 찍힐 위치(스냅 후보). 얇은 링 + 중심 핀 + 글로우.
 * - `dot`: 찍힌 정점(진행 중·커밋 공용). 링 + 중심 핀 — 내부가 비쳐 클라우드를
 *   가리지 않는다.
 * - `vertex`: 선택된 도형의 드래그 가능한 정점 핸들. 흰 코어 + 액센트 링.
 * - `midpoint`: 엣지 중점의 정점 삽입 핸들. 속이 빈 링 + `+` 표시.
 */
export type PointMarkerVariant = 'reticle' | 'dot' | 'vertex' | 'midpoint';

/** 링/코어가 놓이는 텍스처 반경 비율. 스케일 계산과 공유한다. */
const RING_RADIUS = 0.58;
const DOT_RING_RADIUS = 0.5;
const VERTEX_CORE_RADIUS = 0.42;
const VERTEX_RING_RADIUS = 0.56;
const MID_RING_RADIUS = 0.4;

/**
 * 스프라이트 한 변의 월드 크기 = `radius * SCALE[variant]`. 링/코어의 월드
 * 반경이 기존 구 마커(스냅 `1.4r`, 정점 `1.0r` 계열)와 비슷해지도록 잡았다.
 */
const SCALE: Record<PointMarkerVariant, number> = {
  reticle: 5.2, // 링 반경 ≈ 0.58 * 2.6r ≈ 1.5r
  dot: 3.4, // 링 반경 ≈ 0.5 * 1.7r ≈ 0.85r
  vertex: 3.8, // 코어 반경 ≈ 0.42 * 1.9r ≈ 0.8r
  midpoint: 3.8,
};

/** variant 마다 "고리"가 놓인 텍스처 반경. 화면 지름 환산의 기준이다. */
const RING_RATIO: Record<PointMarkerVariant, number> = {
  reticle: RING_RADIUS,
  dot: DOT_RING_RADIUS,
  vertex: VERTEX_RING_RADIUS,
  midpoint: MID_RING_RADIUS,
};

/**
 * 월드 크기 마커가 화면에서 가질 수 있는 고리 지름(px) 범위.
 *
 * 마커는 월드 단위라 확대하면 커지고 축소하면 작아진다 — 그 자체는 의도한
 * 동작이지만, 양 끝이 문제다: 깊게 확대하면 고리가 화면을 덮어 정작 라벨링할
 * 점을 가리고(마커는 `depthTest: false` 라 무조건 위에 그려진다), 멀리
 * 축소하면 점 하나보다 작아져 사라진다. 그래서 크기 변화는 그대로 두되 이
 * 구간 밖으로만 나가지 못하게 자른다.
 */
export const MARKER_MIN_RING_PX = 6;
export const MARKER_MAX_RING_PX = 22;

/**
 * variant 별 상·하한 배율. 정점 삽입 핸들만 한 단계 작게 유지해, 한계에
 * 걸린 뒤에도 정점 핸들과 구분된다.
 */
const CLAMP_FACTOR: Record<PointMarkerVariant, number> = {
  reticle: 1,
  dot: 1,
  vertex: 1,
  midpoint: 0.66,
};

/**
 * 월드 크기 `worldSize`(스프라이트 한 변)를 이번에 그릴 카메라 기준으로 잘라
 * 낸 월드 크기. `worldPerPx` 는 마커 위치에서의 "화면 1px = 월드 몇" 이다.
 *
 * 스프라이트는 텍스처 한 장을 한 변 `worldSize` 인 정사각형에 그대로 입히므로
 * 화면 고리 지름 = 한 변(px) × `RING_RATIO` — variant 마다 고리가 놓인 텍스처
 * 반경이 달라, 자를 때도 이 비율로 환산해야 어떤 마커든 같은 눈금으로 잘린다.
 */
export function clampMarkerWorldSize(
  worldSize: number,
  variant: PointMarkerVariant,
  worldPerPx: number
): number {
  if (!(worldPerPx > 0)) {
    return worldSize;
  }
  const perSide = RING_RATIO[variant] / CLAMP_FACTOR[variant];
  const sidePx = worldSize / worldPerPx;
  const clamped = Math.min(
    Math.max(sidePx, MARKER_MIN_RING_PX / perSide),
    MARKER_MAX_RING_PX / perSide
  );
  return clamped * worldPerPx;
}

/**
 * depth 를 무시하는 마커끼리의 겹침 순서: 커밋된 정점 위에 편집 핸들, 그 위에
 * 스냅 레티클이 오도록 계층을 둔다.
 */
const RENDER_ORDER: Record<PointMarkerVariant, number> = {
  dot: 997,
  vertex: 998,
  midpoint: 998,
  reticle: 999,
};

const textureCache = new Map<string, import('three').CanvasTexture>();

function rgba(THREE: ThreeModule, color: number | string, alpha: number): string {
  const c = new THREE.Color(color);
  const r = Math.round(c.r * 255);
  const g = Math.round(c.g * 255);
  const b = Math.round(c.b * 255);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function mix(
  THREE: ThreeModule,
  color: number | string,
  target: number,
  t: number
): string {
  return `#${new THREE.Color(color).lerp(new THREE.Color(target), t).getHexString()}`;
}

function markerTexture(
  THREE: ThreeModule,
  variant: PointMarkerVariant,
  color: number | string
): import('three').CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const hex = new THREE.Color(color).getHexString();
  const key = `${variant}:${hex}`;
  const cached = textureCache.get(key);
  if (cached) {
    return cached;
  }

  const size = 256;
  const half = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  const px = (f: number) => f * half;

  const ring = (radius: number, width: number, style: string) => {
    ctx.beginPath();
    ctx.arc(half, half, px(radius), 0, Math.PI * 2);
    ctx.lineWidth = px(width);
    ctx.strokeStyle = style;
    ctx.stroke();
  };
  const disc = (radius: number, style: string | CanvasGradient) => {
    ctx.beginPath();
    ctx.arc(half, half, px(radius), 0, Math.PI * 2);
    ctx.fillStyle = style;
    ctx.fill();
  };

  if (variant === 'reticle') {
    // 링 주변에서 정점을 이루는 부드러운 글로우 — 시선을 끌되 면을 덮지 않는다.
    const glow = ctx.createRadialGradient(half, half, 0, half, half, half);
    glow.addColorStop(0, rgba(THREE, color, 0.1));
    glow.addColorStop(0.42, rgba(THREE, color, 0.06));
    glow.addColorStop(RING_RADIUS, rgba(THREE, color, 0.34));
    glow.addColorStop(0.8, rgba(THREE, color, 0.1));
    glow.addColorStop(1, rgba(THREE, color, 0));
    disc(1, glow);
    // 밝은 배경(BEV·직교 뷰)에서도 윤곽이 살도록 어두운 대비 링을 깔고,
    // 그 위에 본 링 + 밝은 헤어라인을 겹쳐 정밀 조준선처럼 보이게 한다.
    ring(RING_RADIUS, 0.17, 'rgba(15, 23, 42, 0.4)');
    ring(RING_RADIUS, 0.09, rgba(THREE, color, 1));
    ring(RING_RADIUS, 0.03, rgba(THREE, mix(THREE, color, 0xffffff, 0.65), 0.9));
    // 실제 찍힐 지점을 가리키는 중심 핀.
    disc(0.16, rgba(THREE, color, 1));
    disc(0.07, 'rgba(255, 255, 255, 0.95)');
  } else if (variant === 'dot') {
    // 채워진 구슬 대신 링 + 중심 핀 — 내부가 비쳐 뒤의 포인트가 그대로 보인다.
    const glow = ctx.createRadialGradient(half, half, 0, half, half, half);
    glow.addColorStop(0, rgba(THREE, color, 0));
    glow.addColorStop(DOT_RING_RADIUS, rgba(THREE, color, 0.28));
    glow.addColorStop(0.78, rgba(THREE, color, 0.08));
    glow.addColorStop(1, rgba(THREE, color, 0));
    disc(1, glow);
    // 밝은 면 위에서도 윤곽이 살도록 어두운 대비 링을 깔고 본 링을 겹친다.
    ring(DOT_RING_RADIUS, 0.16, 'rgba(15, 23, 42, 0.45)');
    ring(DOT_RING_RADIUS, 0.09, rgba(THREE, color, 1));
    ring(DOT_RING_RADIUS, 0.03, rgba(THREE, mix(THREE, color, 0xffffff, 0.6), 0.9));
    // 실제 정점 좌표를 가리키는 중심 핀.
    disc(0.16, rgba(THREE, color, 1));
    disc(0.06, 'rgba(255, 255, 255, 0.95)');
  } else if (variant === 'vertex') {
    // 드래그 핸들: 흰 코어가 잡을 대상을, 클래스색 액센트 링이 소속을 알려준다.
    const shadow = ctx.createRadialGradient(
      half,
      half,
      px(VERTEX_CORE_RADIUS),
      half,
      half,
      half
    );
    shadow.addColorStop(0, 'rgba(15, 23, 42, 0.35)');
    shadow.addColorStop(1, 'rgba(15, 23, 42, 0)');
    disc(1, shadow);
    ring(VERTEX_RING_RADIUS, 0.06, rgba(THREE, color, 0.95));
    const body = ctx.createRadialGradient(
      half - px(0.12),
      half - px(0.12),
      px(0.04),
      half,
      half,
      px(VERTEX_CORE_RADIUS)
    );
    body.addColorStop(0, '#ffffff');
    body.addColorStop(0.7, '#f1f5f9');
    body.addColorStop(1, '#cbd5e1');
    disc(VERTEX_CORE_RADIUS, body);
    ring(VERTEX_CORE_RADIUS, 0.06, 'rgba(15, 23, 42, 0.55)');
  } else {
    // 삽입 핸들: 속이 빈 링 + `+` — "여기를 누르면 정점이 추가된다"를 그대로 그린다.
    ring(MID_RING_RADIUS, 0.14, 'rgba(15, 23, 42, 0.4)');
    ring(MID_RING_RADIUS, 0.07, rgba(THREE, color, 0.95));
    ctx.lineWidth = px(0.07);
    ctx.strokeStyle = rgba(THREE, color, 0.95);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(half - px(0.18), half);
    ctx.lineTo(half + px(0.18), half);
    ctx.moveTo(half, half - px(0.18));
    ctx.lineTo(half, half + px(0.18));
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  textureCache.set(key, texture);
  return texture;
}

/**
 * 항상 카메라를 향하는 포인트 마커 스프라이트를 만든다.
 *
 * `radius` 는 기존 구 마커가 쓰던 기준 반경(`cloudRadius * 0.012` 계열)을 그대로
 * 받는다 — 화면상 크기는 종전과 비슷하게 유지된다. depth 를 무시하고 씬 위에
 * 그려지므로 클라우드에 가려지지 않는다. 그래서 월드 크기를 그대로 쓰면 확대할수록
 * 클라우드를 덮는데, 캔버스가 렌더 직전 `clampMarkerWorldSize` 로 화면 지름을
 * 잘라 준다 — 그 재계산에 필요한 값이 `userData.markerWorldSize/markerVariant` 다.
 *
 * `screenRadius`(px) 를 주면 화면 고정 마커가 된다: 최종 스프라이트 한 변의
 * 픽셀 크기를 `userData.markerScreenSize` 에 남기고, 캔버스가 매 렌더 직전
 * 그리는 카메라·뷰포트 기준으로 월드 스케일을 재계산한다 — 확대/축소해도
 * 사용자에게 보이는 크기가 변하지 않는다. `radius` 는 첫 재계산 전까지의
 * 폴백 스케일로만 쓰인다.
 */
export function createPointMarker(
  THREE: ThreeModule,
  options: {
    color: number | string;
    radius: number;
    variant?: PointMarkerVariant;
    /** 화면 고정 마커의 반지름(px). radius 와 같은 의미의 픽셀 단위 값. */
    screenRadius?: number;
  }
): import('three').Sprite {
  const variant = options.variant ?? 'reticle';
  const texture = markerTexture(THREE, variant, options.color);
  const material = new THREE.SpriteMaterial({
    // 테스트(jsdom) 등 캔버스가 없는 환경에서는 단색 스프라이트로 강등된다.
    ...(texture ? {map: texture} : {color: new THREE.Color(options.color)}),
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  const scale = options.radius * SCALE[variant];
  sprite.scale.set(scale, scale, 1);
  sprite.renderOrder = RENDER_ORDER[variant];
  if (typeof options.screenRadius === 'number' && options.screenRadius > 0) {
    sprite.userData['markerScreenSize'] = options.screenRadius * SCALE[variant];
  } else {
    // 월드 크기 마커: 확대/축소에 따라 크기가 변하되, 캔버스가 렌더 직전
    // clampMarkerWorldSize 로 화면 지름을 상·하한 안으로 잘라 준다.
    sprite.userData['markerWorldSize'] = scale;
    sprite.userData['markerVariant'] = variant;
  }
  return sprite;
}

/**
 * 마커 등장 시 짧은 "락온" 연출: 약간 크게 나타나 제자리로 조여들며 선명해진다.
 * on-demand 렌더 루프와 함께 쓰도록 매 프레임 `requestRedraw` 를 호출하고,
 * 마커가 그룹에서 제거되면(스냅 대상 변경 등) 즉시 멈춘다.
 */
export function popPointMarker(
  sprite: import('three').Sprite,
  requestRedraw: () => void,
  durationMs = 160
): void {
  if (typeof requestAnimationFrame === 'undefined') {
    return;
  }
  const material = sprite.material;
  const baseX = sprite.scale.x;
  const baseY = sprite.scale.y;
  // 캔버스가 렌더 직전 스케일을 덮어쓰는 마커(화면 고정 · 월드 크기 clamp
  // 양쪽)는 직접 스케일 대신 userData 배율(markerPop)로 전달해 재계산에 함께
  // 곱해지게 한다.
  const canvasScaled =
    typeof sprite.userData['markerScreenSize'] === 'number' ||
    typeof sprite.userData['markerWorldSize'] === 'number';
  const start = performance.now();
  const tick = () => {
    if (!sprite.parent) {
      return;
    }
    const t = Math.min(1, (performance.now() - start) / durationMs);
    const ease = 1 - Math.pow(1 - t, 3);
    const s = 1.5 - 0.5 * ease;
    if (canvasScaled) {
      if (t < 1) sprite.userData['markerPop'] = s;
      else delete sprite.userData['markerPop'];
    } else {
      sprite.scale.set(baseX * s, baseY * s, 1);
    }
    material.opacity = 0.35 + 0.65 * ease;
    requestRedraw();
    if (t < 1) {
      requestAnimationFrame(tick);
    }
  };
  tick();
}
