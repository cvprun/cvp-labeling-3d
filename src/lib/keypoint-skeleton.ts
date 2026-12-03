import type {
  KeypointPreset,
  KeypointPresetNode,
  Keypoints3DGeometry,
} from '@/types/dataset';

/** Default accent color for a new skeleton preset / keypoint class. */
export const DEFAULT_SKELETON_COLOR = '#FF3B30';

/**
 * Shape stored under `classes.settings.skeleton`. `nodes`/`edges` match what the
 * class editor and the labeling runtime read; `layout` keeps the schematic joint
 * positions so a preset can round-trip back into the graphical editor.
 */
export interface SkeletonSettings {
  nodes: string[];
  edges: Array<[number, number]>;
  layout?: Array<[number, number]>;
  /**
   * Schematic joint positions in 3D, carried from a 3D (keypoints_3d) preset so
   * its depth is not lost when copied into the class. Only present for 3D
   * presets; 2D presets keep the flat {@link layout} above.
   */
  layout3d?: Array<[number, number, number]>;
  /** Joint diameter (schematic px) carried from the preset. */
  pointSize?: number;
  /** Bone stroke width (schematic px) carried from the preset. */
  lineWidth?: number;
  /** Source preset id, so the editor can show which preset a class uses. */
  presetId?: string;
  /**
   * Source preset name, snapshotted at creation so the class editor can label
   * the skeleton even after the original preset is renamed or deleted.
   */
  presetName?: string;
}

/** Build the `settings` object (with a `skeleton` key) for a keypoint class. */
export function skeletonSettingsFromPreset(preset: KeypointPreset): {
  skeleton: SkeletonSettings;
} {
  const is3d = preset.dimensions === 3;
  return {
    skeleton: {
      nodes: preset.nodes.map(n => n.name),
      edges: preset.edges,
      layout: preset.nodes.map(n => [n.x, n.y] as [number, number]),
      // Keep the depth axis for 3D presets so it survives into the class.
      ...(is3d
        ? {
            layout3d: preset.nodes.map(
              n => [n.x, n.y, n.z ?? 0] as [number, number, number]
            ),
          }
        : {}),
      pointSize: preset.point_size,
      lineWidth: preset.line_width,
      presetId: preset.id,
      presetName: preset.name,
    },
  };
}

/** Read a class's stored skeleton template back into a structured form. */
export function skeletonFromSettings(
  settings: Record<string, unknown> | undefined
): SkeletonSettings | undefined {
  const skel = settings?.skeleton as SkeletonSettings | undefined;
  if (!skel || !Array.isArray(skel.nodes) || skel.nodes.length === 0) {
    return undefined;
  }
  return {
    nodes: skel.nodes,
    edges: Array.isArray(skel.edges) ? skel.edges : [],
    layout: Array.isArray(skel.layout) ? skel.layout : undefined,
    layout3d: Array.isArray(skel.layout3d) ? skel.layout3d : undefined,
    pointSize: typeof skel.pointSize === 'number' ? skel.pointSize : undefined,
    lineWidth: typeof skel.lineWidth === 'number' ? skel.lineWidth : undefined,
    presetId: typeof skel.presetId === 'string' ? skel.presetId : undefined,
    presetName: typeof skel.presetName === 'string' ? skel.presetName : undefined,
  };
}

/**
 * Recover which preset a class's stored skeleton came from. Prefers the id
 * recorded in `settings` (newer classes); falls back to matching joint names so
 * classes saved before the id was stored still resolve to their preset.
 */
export function matchSkeletonPresetId(
  settings: Record<string, unknown> | undefined,
  presets: KeypointPreset[]
): string | null {
  const skel = skeletonFromSettings(settings);
  if (!skel) {
    return null;
  }
  if (skel.presetId && presets.some(p => p.id === skel.presetId)) {
    return skel.presetId;
  }
  const match = presets.find(
    p =>
      p.nodes.length === skel.nodes.length &&
      p.nodes.every((n, i) => n.name === skel.nodes[i])
  );
  return match?.id ?? null;
}

/**
 * Orthonormal frame the schematic skeleton is dropped into, plus the world size
 * its largest span should cover. The 3D editor builds this from the camera so a
 * placed skeleton always faces the labeler, mirroring how the 2D editor drops
 * one flat onto the image.
 */
export interface SkeletonFrame3D {
  center: [number, number, number];
  /** Schematic +x direction (screen right). */
  right: [number, number, number];
  /** Schematic -y direction (screen up; schematic y grows downward). */
  up: [number, number, number];
  /** Schematic +z direction (depth, away from the viewer). */
  forward: [number, number, number];
  /** World length the skeleton's largest schematic span is scaled to. */
  size: number;
}

/**
 * Place every joint of a templated skeleton at once, centered on `frame.center`
 * — the 3D counterpart of the 2D editor's drop-the-whole-skeleton placement.
 * A 3D preset's `layout3d` keeps its depth; a flat 2D preset lands in the plane
 * spanned by `right`/`up`. Joints are then fine-tuned by dragging them.
 */
export function layoutSkeleton3D(
  skel: SkeletonSettings,
  frame: SkeletonFrame3D
): Keypoints3DGeometry {
  const count = skel.nodes.length;
  const layout: Array<[number, number, number]> =
    skel.layout3d?.length === count
      ? skel.layout3d
      : skel.layout?.length === count
        ? skel.layout.map(([x, y]) => [x, y, 0])
        : // No schematic positions: fall back to a ring so the joints at least
          // start apart from each other instead of stacked on one spot.
          Array.from({length: count}, (_, i) => {
            const angle = (i / Math.max(count, 1)) * Math.PI * 2 - Math.PI / 2;
            return [Math.cos(angle), Math.sin(angle), 0] as [number, number, number];
          });
  const axisRange = (i: 0 | 1 | 2) => {
    const vs = layout.map(p => p[i]);
    const min = Math.min(...vs);
    const max = Math.max(...vs);
    return {min, max, span: max - min, center: (min + max) / 2};
  };
  const rx = axisRange(0);
  const ry = axisRange(1);
  const rz = axisRange(2);
  const scale = frame.size / Math.max(rx.span, ry.span, rz.span, 1e-6);
  return {
    nodes: layout.map(([x, y, z], i) => {
      const u = (x - rx.center) * scale;
      // Schematic y grows downward (screen convention); world up is its inverse.
      const v = -(y - ry.center) * scale;
      const w = (z - rz.center) * scale;
      return {
        name: skel.nodes[i],
        x:
          frame.center[0] + u * frame.right[0] + v * frame.up[0] + w * frame.forward[0],
        y:
          frame.center[1] + u * frame.right[1] + v * frame.up[1] + w * frame.forward[1],
        z:
          frame.center[2] + u * frame.right[2] + v * frame.up[2] + w * frame.forward[2],
        visibility: 2 as const,
      };
    }),
    edges: skel.edges,
  };
}

/**
 * Lay nodes out on a circle when a preset has none yet, so a fresh preset still
 * renders something sensible in the editor.
 */
export function radialLayout(count: number, radius = 160): KeypointPresetNode[] {
  return Array.from({length: count}, (_, i) => {
    const angle = (i / Math.max(count, 1)) * Math.PI * 2 - Math.PI / 2;
    return {
      name: `joint_${i}`,
      x: Math.round(radius + radius * Math.cos(angle)),
      y: Math.round(radius + radius * Math.sin(angle)),
    };
  });
}
