import {describe, expect, it} from 'vitest';

import {
  dimensionPlacementStep,
  sceneNavFor,
  shortcutGroups,
  TOOL_DEF_MAP,
  TOOL_DEFS,
  toolDefsFor,
  toolForShortcut,
} from '@/constants/tools';

describe('annotationTools', () => {
  // The page dispatcher maps a letter to the FIRST tool carrying it, so a
  // duplicate silently makes the later tool unreachable.
  it('gives every tool a distinct shortcut', () => {
    const shortcuts = TOOL_DEFS.map(def => def.shortcut);
    expect(new Set(shortcuts).size).toBe(shortcuts.length);
  });

  it('puts the comment tool last', () => {
    expect(TOOL_DEFS.at(-1)?.tool).toBe('comment');
    expect(toolForShortcut('c')).toBe('comment');
  });

  it('drops the comment tool and its shortcuts without the issues feature', () => {
    const features = {issues: false};
    expect(toolDefsFor(features).map(def => def.tool)).not.toContain('comment');
    expect(toolDefsFor(features)).toHaveLength(TOOL_DEFS.length - 1);
    expect(toolForShortcut('c', features)).toBeUndefined();
    const labels = shortcutGroups(features).flatMap(g => g.rows.map(r => r.label));
    expect(labels).not.toContain('annotate.tools.comment');
    expect(labels).not.toContain('annotate.help.toggleComments');
    expect(labels).toContain('annotate.help.toggleGrid');
  });

  // 클라우드 · 에이전트 분할(매직 완드)은 옮기지 않았다. W 는 어느 도구에도 묶이지 않는다.
  it('offers no magic wand', () => {
    expect(Object.keys(TOOL_DEF_MAP)).not.toContain('magic-wand');
    expect(toolForShortcut('w')).toBeUndefined();
  });

  it('offers no pan tool', () => {
    // 화면 이동은 우상단 기즈모와 가운데/Ctrl 드래그가 맡고, 왼쪽 드래그는 늘 회전.
    expect(Object.keys(TOOL_DEF_MAP)).not.toContain('pan');
    expect(toolForShortcut('m')).toBeUndefined();
  });

  it('selects the cuboid tool with B', () => {
    expect(toolForShortcut('b')).toBe('cuboid');
  });

  it('ignores a letter no tool claims', () => {
    expect(toolForShortcut('r')).toBeUndefined();
  });

  it('adds the sequence keys and drops cloning from the previous sample only for a sequence', () => {
    const single = shortcutGroups();
    const sequence = shortcutGroups(undefined, {sequence: true});
    const labels = (groups: typeof single) =>
      groups.flatMap(g => g.rows.map(r => r.label));
    expect(single.map(g => g.titleKey)).not.toContain(
      'annotate.shortcuts.cat.sequence'
    );
    expect(sequence[1].titleKey).toBe('annotate.shortcuts.cat.sequence');
    expect(labels(single)).toContain('annotate.help.clonePrev');
    expect(labels(sequence)).not.toContain('annotate.help.clonePrev');
    expect(labels(sequence)).toEqual(
      expect.arrayContaining([
        'annotate.help.seqPlay',
        'annotate.help.seqStep',
        'annotate.help.seqKeyframe',
        'annotate.help.seqKeyframeRemove',
      ])
    );
  });

  it('has no time-series tools or shortcuts', () => {
    const labels = [
      ...shortcutGroups().flatMap(g => g.rows.map(r => r.label)),
      ...sceneNavFor('select').map(r => r.label),
    ];
    expect(labels.filter(label => label.startsWith('annotate.help.ts'))).toEqual([]);
    expect(Object.keys(TOOL_DEF_MAP)).not.toContain('range');
  });
});

describe('dimensionPlacementStep', () => {
  // The card states the step instead of listing the click sequence, so the
  // rows must not describe the clicks a second time.
  it('keeps the click sequence out of the dimension help rows', () => {
    const labels = TOOL_DEF_MAP.dimension.help.map(row => row.label);
    expect(labels).not.toContain('annotate.help.placeDimension');
    expect(labels).not.toContain('annotate.help.placeDimensionAngle');
  });

  it.each(['aligned', 'axis'] as const)('walks %s through two points', kind => {
    expect(dimensionPlacementStep(kind, 0)).toBe('annotate.dimension.step.point1');
    expect(dimensionPlacementStep(kind, 1)).toBe('annotate.dimension.step.point2');
    // Both points placed: the cursor now sets where the line and its text sit.
    expect(dimensionPlacementStep(kind, 2)).toBe('annotate.dimension.step.offset');
  });

  // dimensionValue() reads an angle as [side, vertex, side], so the middle
  // click is the vertex — the step wording has to match that order.
  it('asks for the vertex on the second of three angle clicks', () => {
    expect(dimensionPlacementStep('angle', 0)).toBe(
      'annotate.dimension.step.angleSide1'
    );
    expect(dimensionPlacementStep('angle', 1)).toBe(
      'annotate.dimension.step.angleVertex'
    );
    expect(dimensionPlacementStep('angle', 2)).toBe(
      'annotate.dimension.step.angleSide2'
    );
    expect(dimensionPlacementStep('angle', 3)).toBe(
      'annotate.dimension.step.angleOffset'
    );
  });
});
