// COPC (Cloud Optimized Point Cloud) hierarchy parsing for streaming LOD.
//
// A COPC file is a valid LAZ 1.4 file (PDRF 6/7/8) that embeds an octree: a
// required "copc info" VLR right after the header describes the octree cube,
// and "copc hierarchy" pages (32-byte entries) map octree keys to the byte
// range of each node's LAZ-compressed points. This module parses those
// structures into an in-memory `OctreeIndex` — coordinates and byte ranges
// only, never the point data — so the renderer can Range-fetch and decode
// nodes on demand. Framework-free and unit-testable, mirroring point-cloud-las.
//
// Spec: https://copc.io/copc-spec-1.0.pdf

import {parseLasHeader, type LasHeader} from '@/lib/point-cloud-las';

/** The "copc info" VLR payload (160 bytes) describing the octree cube. */
export interface CopcInfo {
  /** Octree cube center in LAS (unscaled world) coordinates. */
  center: [number, number, number];
  /** Half the octree cube edge length; root spans center ± halfSize. */
  halfSize: number;
  /** Point spacing at the root level (world units). */
  spacing: number;
  /** Byte offset of the root hierarchy page. */
  rootHierOffset: number;
  /** Byte size of the root hierarchy page. */
  rootHierSize: number;
  /** [min, max] GPS time across the cloud. */
  gpsTimeRange: [number, number];
}

/** Octree node address: depth level and integer cell coordinates. */
export interface VoxelKey {
  level: number;
  x: number;
  y: number;
  z: number;
}

/**
 * One hierarchy entry. `pointCount === -1` marks a pointer to a child
 * hierarchy page (fetch `offset..offset+byteSize` and parse as a page);
 * otherwise it is a leaf/branch node whose points live at that byte range.
 */
export interface HierarchyEntry {
  key: VoxelKey;
  /** Byte offset of the node's points, or of a child hierarchy page. */
  offset: number;
  /** Byte size of the node's points, or of the child page. */
  byteSize: number;
  /** Point count, or -1 when this entry points to a child hierarchy page. */
  pointCount: number;
}

export const COPC_INFO_VLR_OFFSET_FROM_HEADER = 54;
const HIERARCHY_ENTRY_SIZE = 32;

/** `d-x-y-z` string key for map storage. */
export function voxelKeyToString(key: VoxelKey): string {
  return `${key.level}-${key.x}-${key.y}-${key.z}`;
}

/**
 * Parse the LAS header and the required "copc info" VLR that immediately
 * follows it. Throws when the file is not COPC.
 */
export function parseCopc(buffer: ArrayBuffer): {header: LasHeader; info: CopcInfo} {
  const header = parseLasHeader(buffer);
  const view = new DataView(buffer);
  // LAS 1.4 header size lives at byte 94; VLRs begin right after it, and COPC
  // requires its info VLR to be the very first one.
  const headerSize = view.getUint16(94, true);
  const vlrHeaderStart = headerSize;
  const userId = readAsciiZ(buffer, vlrHeaderStart + 2, 16);
  const recordId = view.getUint16(vlrHeaderStart + 18, true);
  if (userId !== 'copc' || recordId !== 1) {
    throw new Error('Not a COPC file (missing copc info VLR)');
  }
  const p = vlrHeaderStart + COPC_INFO_VLR_OFFSET_FROM_HEADER;
  const info: CopcInfo = {
    center: [
      view.getFloat64(p, true),
      view.getFloat64(p + 8, true),
      view.getFloat64(p + 16, true),
    ],
    halfSize: view.getFloat64(p + 24, true),
    spacing: view.getFloat64(p + 32, true),
    rootHierOffset: Number(view.getBigUint64(p + 40, true)),
    rootHierSize: Number(view.getBigUint64(p + 48, true)),
    gpsTimeRange: [view.getFloat64(p + 56, true), view.getFloat64(p + 64, true)],
  };
  return {header, info};
}

/**
 * Parse a COPC hierarchy page — a tightly packed array of 32-byte entries —
 * from an isolated buffer holding exactly one page.
 */
export function parseHierarchyPage(page: ArrayBuffer): HierarchyEntry[] {
  const view = new DataView(page);
  const count = Math.floor(page.byteLength / HIERARCHY_ENTRY_SIZE);
  const entries: HierarchyEntry[] = [];
  for (let i = 0; i < count; i++) {
    const base = i * HIERARCHY_ENTRY_SIZE;
    entries.push({
      key: {
        level: view.getInt32(base, true),
        x: view.getInt32(base + 4, true),
        y: view.getInt32(base + 8, true),
        z: view.getInt32(base + 12, true),
      },
      offset: Number(view.getBigUint64(base + 16, true)),
      byteSize: view.getInt32(base + 24, true),
      pointCount: view.getInt32(base + 28, true),
    });
  }
  return entries;
}

/**
 * Axis-aligned bounds of an octree node in LAS (unscaled world) coordinates.
 * The root cube is `center ± halfSize`; level `d` divides each axis into
 * `2^d` cells of edge `2*halfSize / 2^d`.
 */
export function nodeBounds(
  key: VoxelKey,
  info: CopcInfo
): {min: [number, number, number]; max: [number, number, number]} {
  const cells = 2 ** key.level;
  const size = (info.halfSize * 2) / cells;
  const minX = info.center[0] - info.halfSize + key.x * size;
  const minY = info.center[1] - info.halfSize + key.y * size;
  const minZ = info.center[2] - info.halfSize + key.z * size;
  return {
    min: [minX, minY, minZ],
    max: [minX + size, minY + size, minZ + size],
  };
}

/**
 * In-memory octree index built incrementally from hierarchy pages. Holds only
 * node coordinates and byte ranges; point data is fetched separately. The
 * renderer seeds it with the root page, then loads child pages lazily as it
 * descends (see `childPagePointer`).
 */
export class OctreeIndex {
  readonly header: LasHeader;
  readonly info: CopcInfo;
  /** Recenter shift applied by the LAS decoder (header bbox minimum). */
  readonly shift: [number, number, number];

  private readonly nodes = new Map<string, HierarchyEntry>();
  private readonly childPages = new Map<string, HierarchyEntry>();

  constructor(header: LasHeader, info: CopcInfo) {
    this.header = header;
    this.info = info;
    this.shift = [header.min[0], header.min[1], header.min[2]];
  }

  /** Ingest a parsed hierarchy page, splitting nodes from child-page pointers. */
  addPage(entries: HierarchyEntry[]): void {
    for (const entry of entries) {
      const key = voxelKeyToString(entry.key);
      if (entry.pointCount === -1) {
        this.childPages.set(key, entry);
      } else {
        this.nodes.set(key, entry);
      }
    }
  }

  /** A loaded node with points, or undefined. */
  getNode(key: VoxelKey): HierarchyEntry | undefined {
    return this.nodes.get(voxelKeyToString(key));
  }

  /** The child hierarchy-page pointer rooted at `key`, if one is pending. */
  childPagePointer(key: VoxelKey): HierarchyEntry | undefined {
    return this.childPages.get(voxelKeyToString(key));
  }

  /** All nodes with points loaded so far. */
  loadedNodes(): HierarchyEntry[] {
    return [...this.nodes.values()];
  }

  /** Total points across loaded nodes. */
  loadedPointCount(): number {
    let total = 0;
    for (const node of this.nodes.values()) {
      total += node.pointCount;
    }
    return total;
  }

  /** Node bounds in world coordinates. */
  bounds(key: VoxelKey) {
    return nodeBounds(key, this.info);
  }

  /**
   * Node bounds recentered to match the LAS decoder's output (which subtracts
   * the header bbox minimum so float32 coordinates stay precise).
   */
  recenteredBounds(key: VoxelKey): {
    min: [number, number, number];
    max: [number, number, number];
  } {
    const b = nodeBounds(key, this.info);
    return {
      min: [
        b.min[0] - this.shift[0],
        b.min[1] - this.shift[1],
        b.min[2] - this.shift[2],
      ],
      max: [
        b.max[0] - this.shift[0],
        b.max[1] - this.shift[1],
        b.max[2] - this.shift[2],
      ],
    };
  }
}

/** The 8 child keys of an octree node (some may not exist in the tree). */
export function childKeys(key: VoxelKey): VoxelKey[] {
  const level = key.level + 1;
  const bx = key.x * 2;
  const by = key.y * 2;
  const bz = key.z * 2;
  const keys: VoxelKey[] = [];
  for (let i = 0; i < 8; i++) {
    keys.push({
      level,
      x: bx + (i & 1),
      y: by + ((i >> 1) & 1),
      z: bz + ((i >> 2) & 1),
    });
  }
  return keys;
}

function readAsciiZ(buffer: ArrayBuffer, offset: number, maxLen: number): string {
  const bytes = new Uint8Array(buffer, offset, maxLen);
  let end = 0;
  while (end < maxLen && bytes[end] !== 0) {
    end++;
  }
  return new TextDecoder('ascii').decode(bytes.subarray(0, end));
}
