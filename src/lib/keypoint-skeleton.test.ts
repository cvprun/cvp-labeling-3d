import {describe, expect, it} from 'vitest';

import {
  layoutSkeleton3D,
  matchSkeletonPresetId,
  type SkeletonFrame3D,
  skeletonFromSettings,
  skeletonSettingsFromPreset,
} from '@/lib/keypoint-skeleton';
import type {KeypointPreset} from '@/types/dataset';

function makePreset(overrides: Partial<KeypointPreset> = {}): KeypointPreset {
  return {
    id: 'preset-1',
    project_id: 'proj-1',
    name: 'COCO',
    slug: null,
    description: null,
    dimensions: 2,
    nodes: [
      {name: 'nose', x: 0, y: 0},
      {name: 'left_eye', x: 1, y: 1},
    ],
    edges: [[0, 1]],
    color: '#FF3B30',
    point_size: 6,
    line_width: 2,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('matchSkeletonPresetId', () => {
  it('returns null when the class has no skeleton settings', () => {
    expect(matchSkeletonPresetId({}, [makePreset()])).toBeNull();
    expect(matchSkeletonPresetId(undefined, [makePreset()])).toBeNull();
  });

  it('resolves by the stored presetId', () => {
    const preset = makePreset({id: 'preset-42'});
    const settings = skeletonSettingsFromPreset(preset);
    expect(matchSkeletonPresetId(settings, [preset])).toBe('preset-42');
  });

  it('falls back to joint-name matching when no presetId is stored', () => {
    const preset = makePreset({id: 'preset-7'});
    // Legacy settings without the presetId field.
    const settings = {
      skeleton: {
        nodes: preset.nodes.map(n => n.name),
        edges: preset.edges,
      },
    };
    expect(matchSkeletonPresetId(settings, [preset])).toBe('preset-7');
  });

  it('ignores a stale presetId that no longer exists and matches by shape', () => {
    const preset = makePreset({id: 'preset-current'});
    const settings = {
      skeleton: {
        nodes: preset.nodes.map(n => n.name),
        edges: preset.edges,
        presetId: 'preset-deleted',
      },
    };
    expect(matchSkeletonPresetId(settings, [preset])).toBe('preset-current');
  });

  it('returns null when no preset matches by id or joint names', () => {
    const settings = {
      skeleton: {nodes: ['head', 'tail'], edges: [[0, 1]]},
    };
    expect(matchSkeletonPresetId(settings, [makePreset()])).toBeNull();
  });
});

describe('skeletonSettingsFromPreset 3D layout', () => {
  it('omits layout3d for 2D presets', () => {
    const {skeleton} = skeletonSettingsFromPreset(makePreset({dimensions: 2}));
    expect(skeleton.layout3d).toBeUndefined();
    expect(skeleton.layout).toEqual([
      [0, 0],
      [1, 1],
    ]);
  });

  it('carries the depth axis for 3D presets and reads it back', () => {
    const preset = makePreset({
      dimensions: 3,
      nodes: [
        {name: 'nose', x: 0, y: 0, z: 5},
        {name: 'left_eye', x: 1, y: 1, z: -3},
      ],
    });
    const {skeleton} = skeletonSettingsFromPreset(preset);
    expect(skeleton.layout3d).toEqual([
      [0, 0, 5],
      [1, 1, -3],
    ]);
    // Round-trips back through the settings reader.
    const read = skeletonFromSettings({skeleton});
    expect(read?.layout3d).toEqual([
      [0, 0, 5],
      [1, 1, -3],
    ]);
  });

  it('defaults missing z to 0 for legacy 3D preset nodes', () => {
    const preset = makePreset({
      dimensions: 3,
      nodes: [
        {name: 'nose', x: 2, y: 4},
        {name: 'left_eye', x: 6, y: 8},
      ],
    });
    const {skeleton} = skeletonSettingsFromPreset(preset);
    expect(skeleton.layout3d).toEqual([
      [2, 4, 0],
      [6, 8, 0],
    ]);
  });
});

describe('layoutSkeleton3D', () => {
  // A camera looking down -Z: schematic x goes world +x, schematic y (down)
  // goes world -y, schematic depth goes world -z.
  const frame: SkeletonFrame3D = {
    center: [0, 0, 0],
    right: [1, 0, 0],
    up: [0, 1, 0],
    forward: [0, 0, -1],
    size: 10,
  };

  it('centers the skeleton on the frame and scales its span to size', () => {
    const {nodes} = layoutSkeleton3D(
      {
        nodes: ['head', 'foot'],
        edges: [[0, 1]],
        // 100 schematic units tall, so the scale is 10/100.
        layout: [
          [0, 0],
          [0, 100],
        ],
      },
      frame
    );
    // The pair straddles the picked point, and schematic +y (down) lands below.
    expect(nodes[0]).toMatchObject({name: 'head', x: 0, y: 5, z: 0});
    expect(nodes[1]).toMatchObject({name: 'foot', x: 0, y: -5, z: 0});
  });

  it('keeps a 3D preset depth, mapping it along the frame forward axis', () => {
    const {nodes, edges} = layoutSkeleton3D(
      {
        nodes: ['a', 'b'],
        edges: [[0, 1]],
        layout: [
          [0, 0],
          [0, 0],
        ],
        layout3d: [
          [0, 0, 0],
          [0, 0, 10],
        ],
      },
      frame
    );
    // Span is 10 and size is 10, so the depth carries through 1:1 onto -z.
    expect(nodes[0]).toMatchObject({x: 0, y: 0, z: 5});
    expect(nodes[1]).toMatchObject({x: 0, y: 0, z: -5});
    expect(edges).toEqual([[0, 1]]);
  });

  it('rings the joints when the preset carries no schematic positions', () => {
    const {nodes} = layoutSkeleton3D({nodes: ['a', 'b', 'c'], edges: []}, frame);
    expect(nodes).toHaveLength(3);
    // Distinct positions, all placed and marked visible.
    expect(new Set(nodes.map(n => `${n.x},${n.y},${n.z}`)).size).toBe(3);
    expect(nodes.every(n => n.visibility === 2)).toBe(true);
  });

  it('places every joint on the picked point for a degenerate layout', () => {
    const {nodes} = layoutSkeleton3D(
      {
        nodes: ['a', 'b'],
        edges: [],
        // Zero span: the scale guard must not divide by zero.
        layout: [
          [3, 3],
          [3, 3],
        ],
      },
      {...frame, center: [1, 2, 3]}
    );
    expect(nodes[0]).toMatchObject({x: 1, y: 2, z: 3});
    expect(nodes[1]).toMatchObject({x: 1, y: 2, z: 3});
  });
});
