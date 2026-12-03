import {describe, expect, it} from 'vitest';

import {
  createPlacementClickGate,
  PLACEMENT_CLICK_SLOP_PX,
} from '@/lib/placement-click-gate';

describe('createPlacementClickGate', () => {
  it('제자리 클릭은 받아들인다', () => {
    const gate = createPlacementClickGate();
    gate.pointerDown(100, 100);
    expect(gate.acceptClick(100, 100)).toBe(true);
  });

  it('슬롭 이내의 흔들림은 클릭으로 본다', () => {
    const gate = createPlacementClickGate();
    gate.pointerDown(100, 100);
    // 3-4-5 → 이동 5px ≤ 슬롭 6px.
    expect(gate.acceptClick(103, 104)).toBe(true);
  });

  it('오빗 드래그의 트레일링 클릭은 거른다', () => {
    // 회귀 방지: 좌드래그 오빗이 끝날 때 발생하는 click 이 배치로 오인되면
    // 회전할 때마다 치수 점·가이드가 찍힌다.
    const gate = createPlacementClickGate();
    gate.pointerDown(100, 100);
    expect(gate.acceptClick(160, 100)).toBe(false);
  });

  it('드래그를 거른 뒤의 새 제스처는 다시 받아들인다', () => {
    const gate = createPlacementClickGate();
    gate.pointerDown(100, 100);
    expect(gate.acceptClick(200, 200)).toBe(false);
    gate.pointerDown(50, 50);
    expect(gate.acceptClick(50, 50)).toBe(true);
  });

  it('pointerdown 기록이 없으면 받아들인다', () => {
    const gate = createPlacementClickGate();
    expect(gate.acceptClick(10, 10)).toBe(true);
  });

  it('suppressNextClick 은 정확히 한 번만 삼킨다', () => {
    const gate = createPlacementClickGate();
    gate.suppressNextClick();
    gate.pointerDown(10, 10);
    expect(gate.acceptClick(10, 10)).toBe(false);
    gate.pointerDown(10, 10);
    expect(gate.acceptClick(10, 10)).toBe(true);
  });

  it('억제는 이동 거리와 무관하게 소모된다', () => {
    const gate = createPlacementClickGate();
    gate.pointerDown(0, 0);
    gate.suppressNextClick();
    // 드래그였더라도 suppress 가 먼저 소모된다 — 다음 제자리 클릭은 통과.
    expect(gate.acceptClick(100, 100)).toBe(false);
    gate.pointerDown(0, 0);
    expect(gate.acceptClick(0, 0)).toBe(true);
  });

  it('기존 객체를 집은 제스처의 트레일링 클릭은 배치로 흐르지 않는다', () => {
    // 회귀 방지: 치수 도구에서 기존 치수를 pointerdown 으로 집으면(선택/오프셋
    // 드래그 시작) 그 제스처의 트레일링 click 이 새 측정을 시작하곤 했다.
    // 집는 순간 suppressNextClick 을 걸면 제자리 클릭이어도 배치가 시작되지
    // 않고, 다음 빈 공간 클릭부터 정상 배치된다.
    const gate = createPlacementClickGate();
    gate.pointerDown(80, 80);
    gate.suppressNextClick();
    expect(gate.acceptClick(80, 80)).toBe(false);
    gate.pointerDown(200, 200);
    expect(gate.acceptClick(200, 200)).toBe(true);
  });

  it('슬롭을 0 으로 주면 모든 이동을 드래그로 본다', () => {
    const gate = createPlacementClickGate(0);
    gate.pointerDown(10, 10);
    expect(gate.acceptClick(11, 10)).toBe(false);
    gate.pointerDown(10, 10);
    expect(gate.acceptClick(10, 10)).toBe(true);
  });

  it('기본 슬롭은 벡터 도구 가드와 같은 6px', () => {
    expect(PLACEMENT_CLICK_SLOP_PX).toBe(6);
  });
});
