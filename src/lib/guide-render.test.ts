import {describe, expect, it} from 'vitest';

import {dashParamsForRadius, guideColorFor} from '@/lib/guide-render';

describe('guideColorFor', () => {
  it('prioritizes selected over hovered and locked', () => {
    const selected = guideColorFor({isLocked: true}, {selected: true, hovered: true});
    const hovered = guideColorFor({isLocked: true}, {hovered: true});
    const locked = guideColorFor({isLocked: true}, {});
    const base = guideColorFor({isLocked: false}, {});
    // 네 상태가 서로 다른 색이어야 시각적으로 구분된다.
    expect(new Set([selected, hovered, locked, base]).size).toBe(4);
  });

  it('falls back to the base color for an idle unlocked guide', () => {
    expect(guideColorFor({isLocked: false}, {})).toBe(0x2dd4bf);
  });

  it('uses the locked color only when not selected or hovered', () => {
    expect(guideColorFor({isLocked: true}, {})).toBe(0x94a3b8);
  });
});

describe('dashParamsForRadius', () => {
  it('scales dash and gap with the cloud radius', () => {
    const small = dashParamsForRadius(1);
    const large = dashParamsForRadius(100);
    expect(large.dashSize).toBeGreaterThan(small.dashSize);
    expect(large.gapSize).toBeGreaterThan(small.gapSize);
    // 대시가 간격보다 길어 선이 끊겨 보이되 형태는 유지된다.
    expect(small.dashSize).toBeGreaterThan(small.gapSize);
  });

  it('applies a floor so tiny clouds still show dashes', () => {
    const tiny = dashParamsForRadius(0);
    expect(tiny.dashSize).toBeGreaterThan(0);
    expect(tiny.gapSize).toBeGreaterThan(0);
  });
});
