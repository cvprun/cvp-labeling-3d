import {render, screen} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';

import OrbitFeedbackOverlay, {
  type OrbitFeedback,
  type ProjectedDirection,
} from '@/components/OrbitFeedbackOverlay';
import {AXIS_COLORS} from '@/lib/transform-gizmo-style';

/** jsdom lays nothing out, so give the SVG a size for the radius math. */
function sizeSvg(svg: Element, width: number, height: number) {
  Object.defineProperty(svg, 'clientWidth', {value: width, configurable: true});
  Object.defineProperty(svg, 'clientHeight', {value: height, configurable: true});
}

/** Camera looking straight down -Z: world X → right, Y → up, Z → viewer. */
const FRONT: ProjectedDirection[] = [
  {x: 1, y: 0, depth: 0},
  {x: 0, y: 1, depth: 0},
  {x: 0, y: 0, depth: 1},
];

function setup(
  initial: OrbitFeedback | null,
  normals: ProjectedDirection[] | null = FRONT
) {
  let state = initial;
  let frame: (() => void) | null = null;
  const unsubscribe = vi.fn();
  const subscribe = vi.fn((cb: () => void) => {
    frame = cb;
    return unsubscribe;
  });
  const project = vi.fn(() => normals);
  render(
    <OrbitFeedbackOverlay read={() => state} project={project} subscribe={subscribe} />
  );
  const svg = screen.getByTestId('orbit-feedback-overlay');
  sizeSvg(svg, 800, 500);
  return {
    svg,
    subscribe,
    unsubscribe,
    set(next: OrbitFeedback | null) {
      state = next;
      frame?.();
    },
  };
}

describe('OrbitFeedbackOverlay', () => {
  it('회전 중이 아니면 숨긴다', () => {
    const {svg, subscribe} = setup(null);
    expect(svg.dataset.active).toBe('false');
    expect(subscribe).toHaveBeenCalledTimes(1);
  });

  it('프레임마다 피벗 위치에 축 색 링 세 개를 그린다', () => {
    const {svg, set} = setup(null);
    set({x: 300, y: 200});
    expect(svg.dataset.active).toBe('true');
    const rings = Array.from(svg.querySelectorAll('ellipse'));
    expect(rings.map(r => r.getAttribute('stroke'))).toEqual([
      AXIS_COLORS.x,
      AXIS_COLORS.y,
      AXIS_COLORS.z,
    ]);
    // 0.42 × min(800, 500) 이 장축. 정면에서 X·Y 링은 선(법선이 화면 평면 안),
    // Z 링은 온전한 원.
    for (const ring of rings) {
      expect(Number(ring.getAttribute('ry'))).toBeCloseTo(210, 6);
      expect(ring.getAttribute('transform')).toContain('translate(300 200)');
    }
    expect(Number(rings[0].getAttribute('rx'))).toBeCloseTo(0.5, 6);
    expect(Number(rings[1].getAttribute('rx'))).toBeCloseTo(0.5, 6);
    expect(Number(rings[2].getAttribute('rx'))).toBeCloseTo(210, 6);
    expect(svg.querySelector('g')?.getAttribute('transform')).toBe(
      'translate(300 200)'
    );
  });

  it('링의 단축은 법선의 화면 방향을 따라 돈다', () => {
    // X 축이 화면 위(view y)를 향하면 X 링의 단축은 화면 세로: rotate(-90).
    const {svg, set} = setup(null, [
      {x: 0, y: 1, depth: 0},
      {x: 0, y: 0, depth: 0.5},
      {x: 1, y: 0, depth: 0},
    ]);
    set({x: 100, y: 100});
    const rings = Array.from(svg.querySelectorAll('ellipse'));
    expect(rings[0].getAttribute('transform')).toBe('translate(100 100) rotate(-90)');
    // 법선의 깊이 성분만큼 단축이 열린다: 0.5 × 210.
    expect(Number(rings[1].getAttribute('rx'))).toBeCloseTo(105, 6);
    expect(rings[2].getAttribute('transform')).toBe('translate(100 100) rotate(0)');
  });

  it('투영이 아직 없으면 피벗만 놓고 링은 건드리지 않는다', () => {
    const {svg, set} = setup(null, null);
    set({x: 40, y: 50});
    expect(svg.dataset.active).toBe('true');
    expect(svg.querySelector('g')?.getAttribute('transform')).toBe('translate(40 50)');
    expect(svg.querySelector('ellipse')?.getAttribute('transform')).toBeNull();
  });

  it('축을 잠그면 그 링만 진해지고 나머지는 흐려진다', () => {
    const {svg, set} = setup(null);
    set({x: 100, y: 100, lockAxis: 'y'});
    const rings = Array.from(svg.querySelectorAll('ellipse'));
    expect(rings.map(r => r.dataset.locked)).toEqual(['false', 'true', 'false']);
    expect(Number(rings[1].getAttribute('stroke-opacity'))).toBeGreaterThan(0.9);
    expect(Number(rings[0].getAttribute('stroke-opacity'))).toBeLessThan(0.2);
    // 잠금을 풀면 셋 다 기본 농도로 돌아온다.
    set({x: 100, y: 100, lockAxis: null});
    for (const ring of rings) {
      expect(ring.getAttribute('stroke-opacity')).toBe('0.4');
    }
  });

  it('제스처가 끝나면 다시 숨긴다', () => {
    const {svg, set} = setup({x: 10, y: 10});
    expect(svg.dataset.active).toBe('true');
    set(null);
    expect(svg.dataset.active).toBe('false');
  });
});
