import {
  Bone,
  Box,
  BoxSelect,
  Hexagon,
  Lasso,
  Locate,
  MessageSquarePlus,
  MousePointer2,
  PenLine,
  Ruler,
  Waypoints,
  type LucideIcon,
} from 'lucide-react';

import type {EditorTool} from '@/store/annotation-editor';

// ---------------------------------------------------------------------------
// This file is the single source of truth for the point-cloud editor: which
// tools it offers, every tool's shortcut and help card, the scene-navigation
// footers, and the full shortcut-dialog reference. UI components and the
// page-level keydown dispatcher all derive from the tables below — never
// hardcode a tool list or a tool shortcut letter anywhere else.
// ---------------------------------------------------------------------------

/**
 * Help-badge sentinels. 'click'/'rightclick'/'dblclick' render a mouse glyph
 * (left button, right button, double left click), 'drag'/'wheel' render a
 * localized word, 'or' renders a muted separator between alternative gestures,
 * and `key:X` renders the literal key.
 */
export type HelpBadge =
  | 'click'
  | 'rightclick'
  | 'middleclick'
  | 'dblclick'
  | 'drag'
  | 'wheel'
  | 'or'
  | `key:${string}`;

export interface HelpRow {
  /** i18n key under `annotate.help.*`. */
  label: string;
  badges: readonly HelpBadge[];
}

export interface ToolDef {
  tool: EditorTool;
  icon: LucideIcon;
  /** i18n key under `annotate.tools.*`. */
  labelKey: string;
  shortcut: string;
  help: readonly HelpRow[];
}

// Single source of truth for the toolbar buttons, their tooltips, and the
// bottom-left "current tool" hint overlay. The toolbar renders in this order.
// No two tools may share a shortcut letter — the page keydown dispatcher maps
// a letter to the first matching tool.
//
// No pan tool: the viewport gizmo (top-right) and middle/Ctrl-drag already
// move the scene, and left-drag always orbits.
export const TOOL_DEFS: readonly ToolDef[] = [
  {
    tool: 'select',
    icon: MousePointer2,
    labelKey: 'annotate.tools.select',
    shortcut: 'V',
    help: [
      {label: 'annotate.help.selectObject', badges: ['click']},
      {label: 'annotate.help.multiSelect', badges: ['key:Shift', 'click']},
      {label: 'annotate.help.transformCuboid', badges: ['key:T', 'key:R']},
      {label: 'annotate.help.delete', badges: ['key:Del']},
    ],
  },
  {
    tool: 'cuboid',
    icon: Box,
    // B for Box: C belongs to the comment tool.
    labelKey: 'annotate.tools.cuboid',
    shortcut: 'B',
    help: [
      {label: 'annotate.help.placeCuboid', badges: ['click']},
      {label: 'annotate.help.createCuboid', badges: ['drag']},
      {label: 'annotate.help.cancelCuboid', badges: ['key:Esc']},
      // Transform-mode hotkeys mirror the toolbar: T translate, R rotate,
      // S scale.
      {
        label: 'annotate.help.transformCuboid',
        badges: ['key:T', 'key:R', 'key:S'],
      },
      {label: 'annotate.help.fitCuboid', badges: ['key:F']},
      {label: 'annotate.help.snapCuboid', badges: ['key:Shift', 'key:F']},
    ],
  },
  {
    tool: 'point-3d',
    icon: Locate,
    labelKey: 'annotate.tools.point3d',
    shortcut: 'I',
    help: [{label: 'annotate.help.createPoint', badges: ['click']}],
  },
  {
    tool: 'polyline-3d',
    icon: Waypoints,
    labelKey: 'annotate.tools.polyline3d',
    shortcut: 'L',
    help: [
      {label: 'annotate.help.addPoint', badges: ['click']},
      {label: 'annotate.help.finish', badges: ['dblclick']},
    ],
  },
  {
    tool: 'polygon-3d',
    icon: Hexagon,
    labelKey: 'annotate.tools.polygon3d',
    shortcut: 'P',
    help: [
      {label: 'annotate.help.addPoint', badges: ['click']},
      {label: 'annotate.help.finish', badges: ['dblclick']},
    ],
  },
  {
    tool: 'keypoint-3d',
    icon: Bone,
    labelKey: 'annotate.tools.keypoint3d',
    shortcut: 'K',
    help: [
      {label: 'annotate.help.placeNode', badges: ['click']},
      {label: 'annotate.help.finish', badges: ['key:Enter']},
    ],
  },
  {
    tool: 'segment-lasso',
    icon: Lasso,
    labelKey: 'annotate.tools.segmentLasso',
    shortcut: 'G',
    help: [
      {label: 'annotate.help.labelRegion', badges: ['drag']},
      {label: 'annotate.help.eraseRegion', badges: ['key:Shift', 'drag']},
    ],
  },
  {
    tool: 'segment-rect',
    icon: BoxSelect,
    labelKey: 'annotate.tools.segmentRect',
    shortcut: 'X',
    help: [
      {label: 'annotate.help.labelRegion', badges: ['drag']},
      {label: 'annotate.help.eraseRegion', badges: ['key:Shift', 'drag']},
    ],
  },
  {
    tool: 'dimension',
    icon: Ruler,
    labelKey: 'annotate.tools.dimension',
    shortcut: 'D',
    // The click sequence is deliberately absent: it changes with the kind and
    // with how far the placement already got, so the hint card states the
    // current step instead (see dimensionPlacementStep).
    help: [
      {label: 'annotate.help.selectDimension', badges: ['click']},
      {label: 'annotate.help.setDimensionOffset', badges: ['drag']},
      {label: 'annotate.help.cycleDimensionKind', badges: ['key:D']},
    ],
  },
  {
    tool: 'guide',
    icon: PenLine,
    labelKey: 'annotate.tools.guide',
    // U for gUide: unused by every other tool (V B I L P K G X D C) and clear
    // of the cuboid transform hotkeys (T R S F).
    shortcut: 'U',
    help: [
      {label: 'annotate.help.placeGuideAxis', badges: ['click']},
      {label: 'annotate.help.placeGuideSegment', badges: ['click', 'click']},
      {label: 'annotate.help.cycleGuideMode', badges: ['key:U']},
      {label: 'annotate.help.cancelDraw', badges: ['key:Esc']},
    ],
  },
  // Last, after every drawing tool: the toolbar renders in TOOL_DEFS order, so
  // this is what puts the review pin at the bottom.
  {
    tool: 'comment',
    icon: MessageSquarePlus,
    labelKey: 'annotate.tools.comment',
    shortcut: 'C',
    help: [{label: 'annotate.help.placeComment', badges: ['click']}],
  },
] as const;

/**
 * host 의 선택 묶음 가운데 도구를 가진 것(docs/guides/host-port.md "선택 묶음"). 묶음이 없으면 그 도구가
 * 도구 막대 · 단축키 · 단축키 목록에서 빠진다.
 */
export interface ToolFeatures {
  issues: boolean;
}

export const ALL_TOOL_FEATURES: ToolFeatures = {issues: true};

/** 묶음이 있어야 쓰는 도구. */
const FEATURE_TOOLS: Partial<Record<EditorTool, keyof ToolFeatures>> = {
  comment: 'issues',
};

function toolEnabled(tool: EditorTool, features: ToolFeatures): boolean {
  const feature = FEATURE_TOOLS[tool];
  return feature === undefined || features[feature];
}

/** 쓸 수 있는 도구(도구 막대 순서). */
export function toolDefsFor(
  features: ToolFeatures = ALL_TOOL_FEATURES
): readonly ToolDef[] {
  return TOOL_DEFS.filter(def => toolEnabled(def.tool, features));
}

/** Quick lookup by tool id. */
export const TOOL_DEF_MAP: Record<string, ToolDef> = Object.fromEntries(
  TOOL_DEFS.map(d => [d.tool, d])
);

/** The tool a plain letter key selects, if any. */
export function toolForShortcut(
  key: string,
  features: ToolFeatures = ALL_TOOL_FEATURES
): EditorTool | undefined {
  const upper = key.toUpperCase();
  return toolDefsFor(features).find(def => def.shortcut === upper)?.tool;
}

// Shown at the bottom of every tool's help card (toolbar tooltip + overlay).
// The perspective view orbits with the left button, pans with the middle
// button, and zooms with the wheel.
export const POINT_CLOUD_SCENE_NAV: readonly HelpRow[] = [
  {label: 'annotate.help.orbit', badges: ['drag']},
  // Holding X/Y/Z during the drag locks the orbit to that world axis.
  {label: 'annotate.help.orbitAxisLock', badges: ['key:X/Y/Z']},
  // Middle-drag pans; OrbitControls also pans on Ctrl/Shift + left-drag while
  // the left button is bound to orbit.
  {
    label: 'annotate.help.moveScene',
    badges: ['middleclick', 'drag', 'or', 'key:Ctrl/Shift', 'drag'],
  },
  {label: 'annotate.help.zoom', badges: ['wheel']},
] as const;

// While a segmentation or cuboid tool is active the left button paints/creates,
// so orbiting moves to the right button (PointCloudCanvas swaps mouseButtons).
export const POINT_CLOUD_RIGHT_ORBIT_SCENE_NAV: readonly HelpRow[] = [
  {label: 'annotate.help.orbit', badges: ['rightclick', 'drag']},
  {label: 'annotate.help.orbitAxisLock', badges: ['key:X/Y/Z']},
  {label: 'annotate.help.moveScene', badges: ['middleclick', 'drag']},
  {label: 'annotate.help.zoom', badges: ['wheel']},
] as const;

/** Tools whose left button is owned by the tool itself, so the scene orbits
 *  with the right button while they are active. */
export function pointCloudToolOwnsLeftButton(tool: EditorTool): boolean {
  return (
    tool === 'segment-lasso' ||
    tool === 'segment-rect' ||
    tool === 'cuboid' ||
    tool === 'dimension' ||
    tool === 'guide'
  );
}

/** The active tool's help rows. */
export function toolHelpFor(tool: EditorTool): readonly HelpRow[] {
  return TOOL_DEF_MAP[tool]?.help ?? [];
}

/**
 * Placement help for the guide tool, keyed by its current kind. Axis guides
 * commit on one click; segment guides need two, so the hint (and its click
 * badges) change with the mode the U key cycles through.
 */
export function guideHelp(kind: 'axis' | 'segment'): readonly HelpRow[] {
  return [
    kind === 'axis'
      ? {label: 'annotate.help.placeGuideAxis', badges: ['click']}
      : {label: 'annotate.help.placeGuideSegment', badges: ['click', 'click']},
    {label: 'annotate.help.cycleGuideMode', badges: ['key:U']},
    {label: 'annotate.help.cancelDraw', badges: ['key:Esc']},
  ];
}

/**
 * 치수 도구의 현재 배치 단계 문구 키.
 *
 * 클릭 순서를 나열하는 대신(길이는 두 점, 각도는 변→꼭짓점→변) 지금 찍어야 할
 * 점 하나만 말한다. `placed` 는 이미 찍은 점 개수이고, 필요한 점을 다 찍은
 * 뒤(aligned·axis 2개, angle 3개)에는 마우스가 치수선·호와 수치 텍스트의
 * 위치를 정하는 마지막 단계다 — 그 클릭이 치수를 확정한다.
 */
export function dimensionPlacementStep(
  kind: 'aligned' | 'axis' | 'angle',
  placed: number
): string {
  if (kind === 'angle') {
    if (placed <= 0) return 'annotate.dimension.step.angleSide1';
    if (placed === 1) return 'annotate.dimension.step.angleVertex';
    if (placed === 2) return 'annotate.dimension.step.angleSide2';
    return 'annotate.dimension.step.angleOffset';
  }
  if (placed <= 0) return 'annotate.dimension.step.point1';
  if (placed === 1) return 'annotate.dimension.step.point2';
  return 'annotate.dimension.step.offset';
}

/** The scene-navigation footer rows for the given tool. */
export function sceneNavFor(tool: EditorTool): readonly HelpRow[] {
  return pointCloudToolOwnsLeftButton(tool)
    ? POINT_CLOUD_RIGHT_ORBIT_SCENE_NAV
    : POINT_CLOUD_SCENE_NAV;
}

// Tools that get an extra tip line under their actions.
export const TOOL_TIP: Partial<Record<EditorTool, string>> = {
  'keypoint-3d': 'annotate.help.keypointTip',
};

export interface ShortcutRow {
  /** i18n key for the action description. */
  label: string;
  /** Key tokens joined with '+', or special tokens (mouse/word). */
  keys: readonly HelpBadge[];
  /** 이 묶음이 있을 때만 보인다. */
  feature?: keyof ToolFeatures;
  /** 시퀀스 샘플에서는 감춘다(그 동작을 쓰지 않는다). */
  singleCloudOnly?: boolean;
}

export interface ShortcutGroup {
  /** i18n key under `annotate.shortcuts.cat.*`. */
  titleKey: string;
  rows: readonly ShortcutRow[];
}

/** The shortcuts-dialog "Tools" group, generated from the toolbar. */
export function toolShortcutGroup(
  features: ToolFeatures = ALL_TOOL_FEATURES
): ShortcutGroup {
  return {
    titleKey: 'annotate.shortcuts.cat.tools',
    rows: toolDefsFor(features)
      .filter(def => def.shortcut.length === 1)
      .map(def => ({
        label: def.labelKey,
        keys: [`key:${def.shortcut}` as HelpBadge],
      })),
  };
}

// Full reference shown in the "keyboard shortcuts" dialog. The tools group is
// generated by toolShortcutGroup() — keep every other row in sync with the
// page keydown dispatcher.
export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    titleKey: 'annotate.shortcuts.cat.selection',
    rows: [
      {label: 'annotate.help.selectObject', keys: ['click']},
      {label: 'annotate.help.multiSelect', keys: ['key:Shift', 'click']},
      {label: 'annotate.help.toggleSelect', keys: ['key:Ctrl', 'click']},
      {label: 'annotate.help.rangeSelect', keys: ['key:Shift', 'click']},
      {label: 'annotate.help.selectAll', keys: ['key:Ctrl', 'key:A']},
      {label: 'annotate.help.cycleObjects', keys: ['key:Tab']},
      {label: 'annotate.help.deselect', keys: ['key:Esc']},
    ],
  },
  {
    titleKey: 'annotate.shortcuts.cat.edit',
    rows: [
      {label: 'annotate.help.duplicate', keys: ['key:Ctrl', 'key:D']},
      {label: 'annotate.help.copy', keys: ['key:Ctrl', 'key:C']},
      {label: 'annotate.help.paste', keys: ['key:Ctrl', 'key:V']},
      {
        label: 'annotate.help.clonePrev',
        keys: ['key:Ctrl', 'key:Shift', 'key:V'],
        singleCloudOnly: true,
      },
      {label: 'annotate.help.delete', keys: ['key:Del']},
      {label: 'annotate.undo', keys: ['key:Ctrl', 'key:Z']},
      {label: 'annotate.redo', keys: ['key:Ctrl', 'key:Shift', 'key:Z']},
      {label: 'annotate.save', keys: ['key:Ctrl', 'key:S']},
    ],
  },
  {
    titleKey: 'annotate.shortcuts.cat.view',
    rows: [
      {label: 'annotate.help.zoom', keys: ['wheel']},
      {label: 'annotate.help.orbitAxisLock', keys: ['drag', 'key:X/Y/Z']},
      {label: 'annotate.help.toggleGrid', keys: ['key:Shift', 'key:G']},
      {
        label: 'annotate.help.toggleComments',
        keys: ['key:Shift', 'key:C'],
        feature: 'issues',
      },
    ],
  },
  {
    titleKey: 'annotate.shortcuts.cat.navigation',
    rows: [
      {label: 'annotate.help.prevSample', keys: ['key:PageUp']},
      {label: 'annotate.help.nextSample', keys: ['key:PageDown']},
      {label: 'annotate.help.selectClass', keys: ['key:0–9']},
    ],
  },
  {
    titleKey: 'annotate.shortcuts.cat.pointCloud',
    rows: [
      {label: 'annotate.help.cameraPreset', keys: ['key:Num7', 'key:Num1', 'key:Num3']},
      {label: 'annotate.help.cameraFit', keys: ['key:Num5']},
      {label: 'annotate.help.transformCuboid', keys: ['key:T', 'key:R', 'key:S']},
      {label: 'annotate.help.fitCuboid', keys: ['key:F']},
      {label: 'annotate.help.snapCuboid', keys: ['key:Shift', 'key:F']},
      {label: 'annotate.help.paintCuboid', keys: ['key:Shift', 'key:P']},
      {label: 'annotate.help.cancelCuboid', keys: ['key:Esc']},
    ],
  },
] as const;

/** 시퀀스 샘플에서만 잡는 키(docs/plans/lidar-sequence.md). 편집기의 키 처리기와 맞춘다. */
export const SEQUENCE_SHORTCUT_GROUP: ShortcutGroup = {
  titleKey: 'annotate.shortcuts.cat.sequence',
  rows: [
    {label: 'annotate.help.seqPlay', keys: ['key:Space']},
    {label: 'annotate.help.seqStep', keys: ['key:←', 'key:→']},
    {label: 'annotate.help.seqStep10', keys: ['key:Shift', 'key:←', 'key:→']},
    {label: 'annotate.help.seqEnds', keys: ['key:Home', 'key:End']},
    {label: 'annotate.help.seqKeyframe', keys: ['key:N']},
    {label: 'annotate.help.seqKeyframeRemove', keys: ['key:Shift', 'key:N']},
  ],
};

/** The dialog groups, tools first. 시퀀스면 "시퀀스" 묶음을 더하고 단일 클라우드 전용 줄을 뺀다. */
export function shortcutGroups(
  features: ToolFeatures = ALL_TOOL_FEATURES,
  options: {sequence?: boolean} = {}
): ShortcutGroup[] {
  const sequence = options.sequence ?? false;
  const groups = SHORTCUT_GROUPS.map(group => ({
    ...group,
    rows: group.rows.filter(
      row =>
        (row.feature === undefined || features[row.feature]) &&
        !(sequence && row.singleCloudOnly)
    ),
  }));
  return sequence
    ? [toolShortcutGroup(features), SEQUENCE_SHORTCUT_GROUP, ...groups]
    : [toolShortcutGroup(features), ...groups];
}
