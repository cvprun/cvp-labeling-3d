import {describe, expect, it} from 'vitest';

import {formatBytes, formatCount, formatDuration} from '@/lib/format';

describe('formatBytes', () => {
  it('reports zero without a unit jump', () => {
    expect(formatBytes(0)).toBe('0 B');
  });

  it('steps up through the binary units', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(1024 * 1024 * 3.5)).toBe('3.5 MB');
  });

  it('never runs out of units', () => {
    // 단위 표가 GB 에서 끝나면 1 TB 가 "1 undefined" 로 출력된다.
    expect(formatBytes(1024 ** 4 * 1.5)).toBe('1.5 TB');
    expect(formatBytes(1024 ** 6)).toBe('1024 PB');
    // 축 눈금은 1 미만의 값도 넘긴다.
    expect(formatBytes(0.5)).toBe('0.5 B');
    expect(formatBytes(-1)).toBe('0 B');
    expect(formatBytes(Number.NaN)).toBe('0 B');
  });
});

describe('formatDuration', () => {
  it('keeps sub-second runs in milliseconds', () => {
    expect(formatDuration(0)).toBe('0ms');
    expect(formatDuration(420)).toBe('420ms');
  });

  it('shows seconds alone under a minute', () => {
    expect(formatDuration(45_000)).toBe('45s');
  });

  it('pairs minutes with the leftover seconds', () => {
    expect(formatDuration(3 * 60_000 + 20_000)).toBe('3m 20s');
    expect(formatDuration(5 * 60_000)).toBe('5m');
  });

  it('drops to hours and minutes for long runs', () => {
    expect(formatDuration(2 * 3_600_000 + 14 * 60_000 + 33_000)).toBe('2h 14m');
    expect(formatDuration(3_600_000)).toBe('1h');
  });

  it('returns a dash for values that cannot be a duration', () => {
    expect(formatDuration(-1)).toBe('—');
    expect(formatDuration(Number.NaN)).toBe('—');
  });
});

describe('formatCount', () => {
  it('leaves small numbers alone — abbreviating them saves nothing', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(999)).toBe('999');
  });

  it('abbreviates in the caller locale', () => {
    expect(formatCount(1200, 'en')).toBe('1.2K');
    expect(formatCount(12000, 'ko')).toBe('1.2만');
  });

  it('clamps negatives and truncates fractions', () => {
    expect(formatCount(-5)).toBe('0');
    expect(formatCount(12.9)).toBe('12');
  });

  it('falls back to the plain number for an unusable locale tag', () => {
    expect(formatCount(1500, 'not a locale')).toBe('1500');
  });
});
