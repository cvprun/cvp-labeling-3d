// Streaming-LOD runtime for CVPO octree derivatives: opens the file with two
// Range reads (header, hierarchy), then keeps a pool of per-node THREE.Points
// in a group — camera moves reselect visible nodes (frustum + projected size +
// point budget), missing nodes are Range-fetched and decoded off-thread, and
// an LRU cap evicts off-screen nodes. View-only: segmentation/picking stay on
// the full-load path (the original file remains the editing ground truth).
//
// The three.js module is injected (the canvas already lazy-imports it) so this
// file never pulls three into the eager bundle.

import {voxelKeyToString} from '@/lib/point-cloud-copc';
import type {OctreeIndex} from '@/lib/point-cloud-copc';
import {
  CVPO_HEADER_SIZE,
  cvpoOctreeIndex,
  nodePositionsFloat32,
  parseCvpoHeader,
  type CvpoHeader,
  type CvpoNodePoints,
} from '@/lib/point-cloud-cvpo';
import {decodeCvpoNodeOffThread} from '@/lib/point-cloud-cvpo-worker-proxy';
import {
  frustumPlanesFromMatrix,
  selectVisibleNodes,
  type LodCamera,
  type SelectedNode,
} from '@/lib/point-cloud-lod';

type ThreeModule = typeof import('three');
type ThreeBufferGeometry = import('three').BufferGeometry;
type ThreeGroup = import('three').Group;
type ThreePoints = import('three').Points;
type ThreePointsMaterial = import('three').PointsMaterial;
type ThreeCamera =
  import('three').PerspectiveCamera | import('three').OrthographicCamera;

/** Reads `length` bytes at `offset` from the CVPO object (HTTP Range). */
export type CvpoRangeReader = (offset: number, length: number) => Promise<ArrayBuffer>;

/**
 * Color views the streaming renderer supports. Label/texture views need
 * full-load data (segmentation buffers, UVs) and fall back to RGB upstream.
 */
export type CvpoColorView = 'rgb' | 'height' | 'intensity';

export interface CvpoLodStats {
  totalPoints: number;
  /** Points in the currently selected (and loaded) nodes. */
  shownPoints: number;
  loadedNodes: number;
  /** Nodes selected but still fetching/decoding. */
  loadingNodes: number;
}

export interface CvpoLodRuntimeOptions {
  /** Maximum points across selected nodes per frame. */
  pointBudget?: number;
  /** Skip nodes whose projected size is under this many pixels. */
  minScreenSize?: number;
  /** Loaded-node cache cap, as a multiple of the point budget. */
  cacheFactor?: number;
  /** Axis for the fallback height colormap when the cloud has no RGB. */
  colorAxis?: 'y' | 'z';
  /** Initial color view (default 'rgb'; unavailable data falls back to height). */
  colorView?: CvpoColorView;
  pointSize?: number;
  /** A node arrived or visibility changed — request a redraw. */
  onChange?: () => void;
  onStats?: (stats: CvpoLodStats) => void;
  onError?: (error: Error) => void;
}

interface LoadedNode {
  points: ThreePoints;
  pointCount: number;
  lastUsed: number;
  /** Source attributes kept for color-view switches (positions live in the geometry). */
  rgb: {r: Uint8Array; g: Uint8Array; b: Uint8Array} | null;
  intensity: Uint16Array | null;
}

const DEFAULT_POINT_BUDGET = 3_000_000;
// A child node is drawn only once its bounding sphere spans this many pixels.
// At that size the parent's sampling grid (128 voxels per node edge, see
// point-cloud-octree-build) puts its points ~1.4 px apart, so with the default
// 2 px point size the parent alone already covers the area and the child's
// extra points would add nothing visible.
const DEFAULT_MIN_SCREEN_SIZE = 150;
const DEFAULT_CACHE_FACTOR = 2;
const MAX_CONCURRENT_LOADS = 4;

export class CvpoLodRuntime {
  readonly header: CvpoHeader;
  readonly group: ThreeGroup;

  private readonly three: ThreeModule;
  private readonly read: CvpoRangeReader;
  private readonly index: OctreeIndex;
  private readonly options: CvpoLodRuntimeOptions;
  private readonly material: ThreePointsMaterial;
  private readonly loaded = new Map<string, LoadedNode>();
  private readonly inflight = new Set<string>();
  private frame = 0;
  private loadingCount = 0;
  private lastSelection: SelectedNode[] = [];
  private lastCamera: {position: [number, number, number]; view: number[]} | null =
    null;
  private disposed = false;
  private colorView: CvpoColorView;
  /** Observed intensity range across loaded nodes (grows as nodes arrive). */
  private intensityRange: [number, number] | null = null;
  /** Monotonic version of the pickable-node set (load/evict/visibility). */
  private pickVersionCounter = 0;

  private constructor(
    three: ThreeModule,
    read: CvpoRangeReader,
    header: CvpoHeader,
    index: OctreeIndex,
    options: CvpoLodRuntimeOptions
  ) {
    this.three = three;
    this.read = read;
    this.header = header;
    this.index = index;
    this.options = options;
    this.group = new three.Group();
    this.group.name = 'cvpo-lod';
    this.colorView = options.colorView ?? 'rgb';
    // Node positions are min-shifted for float32 precision; translating the
    // group restores the original file's coordinate frame so annotations and
    // the full-load cloud (which parses in that frame) line up.
    this.group.position.set(header.min[0], header.min[1], header.min[2]);
    this.material = new three.PointsMaterial({
      size: options.pointSize ?? 2,
      vertexColors: true,
      sizeAttenuation: false,
    });
  }

  /** Open a CVPO object: two Range reads (fixed header, then hierarchy). */
  static async open(
    three: ThreeModule,
    read: CvpoRangeReader,
    options: CvpoLodRuntimeOptions = {}
  ): Promise<CvpoLodRuntime> {
    const head = await read(0, CVPO_HEADER_SIZE);
    const header = parseCvpoHeader(head);
    const hierarchy = await read(header.hierarchyOffset, header.hierarchyByteSize);
    const index = cvpoOctreeIndex(header, hierarchy);
    return new CvpoLodRuntime(three, read, header, index, options);
  }

  /** Cloud bounds recentered to the decoder's shift (min at the origin). */
  recenteredBounds(): {min: [number, number, number]; max: [number, number, number]} {
    const {min, max} = this.header;
    return {
      min: [0, 0, 0],
      max: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
    };
  }

  /**
   * Cloud bounds in the scene's world frame (= the original file frame the
   * translated group renders in) — use these for camera framing.
   */
  worldBounds(): {min: [number, number, number]; max: [number, number, number]} {
    const {min, max} = this.header;
    return {min: [...min], max: [...max]};
  }

  /**
   * Reselect nodes for the camera. Cheap when the camera hasn't moved past a
   * small threshold (pass `force` after loads/resizes). Missing nodes load
   * asynchronously and fire `onChange` as they arrive.
   */
  update(camera: ThreeCamera, screenHeight: number, force = false): void {
    if (this.disposed) {
      return;
    }
    camera.updateMatrixWorld();
    // Node bounds from the hierarchy are min-shifted (local frame), while the
    // group is translated back to the file frame — bring the camera into the
    // local frame so frustum culling and screen-size math stay consistent.
    const [mx, my, mz] = this.header.min;
    const shift = new this.three.Matrix4().makeTranslation(mx, my, mz);
    const view = new this.three.Matrix4()
      .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .multiply(shift)
      .elements.slice();
    const position: [number, number, number] = [
      camera.position.x - mx,
      camera.position.y - my,
      camera.position.z - mz,
    ];
    if (!force && this.lastCamera) {
      const spanEps = 1e-4;
      let same = true;
      for (let i = 0; i < 16 && same; i++) {
        if (Math.abs(view[i] - this.lastCamera.view[i]) > spanEps) {
          same = false;
        }
      }
      if (same) {
        return;
      }
    }
    this.lastCamera = {position, view};

    const lodCamera: LodCamera = {
      position,
      frustumPlanes: frustumPlanesFromMatrix(view),
      fovY: (('fov' in camera ? camera.fov : 50) * Math.PI) / 180,
      screenHeight,
      // Ortho zoom shrinks the frustum while the camera stays put, so node
      // sizes must come from the covered height, not from the distance.
      orthoViewHeight:
        'isOrthographicCamera' in camera && camera.isOrthographicCamera
          ? (camera.top - camera.bottom) / (camera.zoom || 1)
          : undefined,
    };
    const selection = selectVisibleNodes(this.index, lodCamera, {
      pointBudget: this.options.pointBudget ?? DEFAULT_POINT_BUDGET,
      minScreenSize: this.options.minScreenSize ?? DEFAULT_MIN_SCREEN_SIZE,
    });
    this.frame++;
    this.lastSelection = selection.nodes;

    const selected = new Set<string>();
    let visibilityChanged = false;
    // Closest/biggest first so loads fill the screen center before the fringe.
    for (const node of selection.nodes) {
      const id = voxelKeyToString(node.key);
      selected.add(id);
      const entry = this.loaded.get(id);
      if (entry) {
        if (!entry.points.visible) visibilityChanged = true;
        entry.points.visible = true;
        entry.lastUsed = this.frame;
      } else {
        this.enqueueLoad(id, node);
      }
    }
    for (const [id, entry] of this.loaded) {
      if (!selected.has(id)) {
        if (entry.points.visible) visibilityChanged = true;
        entry.points.visible = false;
      }
    }
    if (visibilityChanged) this.pickVersionCounter++;
    this.evict();
    this.emitStats();
  }

  /**
   * Version of the pickable-node set — bumps whenever a node arrives, gets
   * evicted or flips visibility, so a GPU picking scene built from
   * `pickNodes()` knows exactly when it is stale.
   */
  get pickVersion(): number {
    return this.pickVersionCounter;
  }

  /**
   * Currently visible loaded nodes for a GPU picking pass. Geometry positions
   * are min-shifted (local frame) — render them under a group translated by
   * `header.min`, exactly like `group` itself.
   */
  pickNodes(): Array<{geometry: ThreeBufferGeometry; count: number}> {
    const out: Array<{geometry: ThreeBufferGeometry; count: number}> = [];
    for (const entry of this.loaded.values()) {
      if (!entry.points.visible) continue;
      out.push({geometry: entry.points.geometry, count: entry.pointCount});
    }
    return out;
  }

  setPointSize(size: number): void {
    this.material.size = size;
    this.options.onChange?.();
  }

  /** Switch the color view and repaint every loaded node in place. */
  setColorView(view: CvpoColorView): void {
    if (view === this.colorView || this.disposed) {
      return;
    }
    this.colorView = view;
    this.recolorAll();
    this.options.onChange?.();
  }

  dispose(): void {
    this.disposed = true;
    for (const entry of this.loaded.values()) {
      entry.points.geometry.dispose();
      this.group.remove(entry.points);
    }
    this.loaded.clear();
    this.material.dispose();
    this.group.removeFromParent();
  }

  private emitStats(): void {
    if (!this.options.onStats) {
      return;
    }
    let shown = 0;
    for (const node of this.lastSelection) {
      if (this.loaded.has(voxelKeyToString(node.key))) {
        shown += node.entry.pointCount;
      }
    }
    this.options.onStats({
      totalPoints: this.header.pointCount,
      shownPoints: shown,
      loadedNodes: this.loaded.size,
      loadingNodes: this.inflight.size,
    });
  }

  private enqueueLoad(id: string, node: SelectedNode): void {
    if (this.inflight.has(id) || this.loadingCount >= MAX_CONCURRENT_LOADS) {
      return;
    }
    this.inflight.add(id);
    this.loadingCount++;
    void (async () => {
      try {
        const chunk = await this.read(node.entry.offset, node.entry.byteSize);
        if (this.disposed) {
          return;
        }
        const decoded = await decodeCvpoNodeOffThread(
          chunk,
          node.entry.pointCount,
          this.header.dimensions
        );
        if (this.disposed) {
          return;
        }
        this.addNode(id, decoded);
      } catch (err) {
        this.options.onError?.(err instanceof Error ? err : new Error(String(err)));
      } finally {
        this.inflight.delete(id);
        this.loadingCount--;
        if (!this.disposed) {
          this.emitStats();
          // A slot freed up — pull the next missing selected node in.
          for (const pending of this.lastSelection) {
            const pendingId = voxelKeyToString(pending.key);
            if (!this.loaded.has(pendingId) && !this.inflight.has(pendingId)) {
              this.enqueueLoad(pendingId, pending);
              break;
            }
          }
        }
      }
    })();
  }

  private addNode(id: string, decoded: CvpoNodePoints): void {
    const THREE = this.three;
    const positions = nodePositionsFloat32(decoded, this.header);
    const rgb =
      decoded.r && decoded.g && decoded.b
        ? {r: decoded.r, g: decoded.g, b: decoded.b}
        : null;
    const intensity = decoded.intensity ?? null;
    const rangeGrew = intensity ? this.growIntensityRange(intensity) : false;
    const colors = new Float32Array(decoded.count * 3);
    this.paintColors(colors, positions, rgb, intensity);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeBoundingSphere();
    const points = new THREE.Points(geometry, this.material);
    points.name = `cvpo-node-${id}`;
    this.group.add(points);
    this.loaded.set(id, {
      points,
      pointCount: decoded.count,
      lastUsed: this.frame,
      rgb,
      intensity,
    });
    this.pickVersionCounter++;
    // A wider intensity range re-scales every node already on screen.
    if (rangeGrew && this.colorView === 'intensity') {
      this.recolorAll();
    }
    this.options.onChange?.();
  }

  /** Extend the global intensity range; true when it actually grew. */
  private growIntensityRange(intensity: Uint16Array): boolean {
    let [lo, hi] = this.intensityRange ?? [Infinity, -Infinity];
    const prevLo = lo;
    const prevHi = hi;
    for (let i = 0; i < intensity.length; i++) {
      const v = intensity[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    this.intensityRange = [lo, hi];
    return lo < prevLo || hi > prevHi;
  }

  /** Repaint every loaded node's color attribute for the current view. */
  private recolorAll(): void {
    for (const entry of this.loaded.values()) {
      const geometry = entry.points.geometry;
      const positions = geometry.getAttribute('position').array as Float32Array;
      const colorAttr = geometry.getAttribute(
        'color'
      ) as import('three').BufferAttribute;
      this.paintColors(
        colorAttr.array as Float32Array,
        positions,
        entry.rgb,
        entry.intensity
      );
      colorAttr.needsUpdate = true;
    }
  }

  /**
   * Paint `colors` for the current view. Views whose data is missing fall
   * back: rgb → height, intensity → height.
   */
  private paintColors(
    colors: Float32Array,
    positions: Float32Array,
    rgb: {r: Uint8Array; g: Uint8Array; b: Uint8Array} | null,
    intensity: Uint16Array | null
  ): void {
    const n = colors.length / 3;
    if (this.colorView === 'rgb' && rgb) {
      for (let i = 0; i < n; i++) {
        colors[i * 3] = rgb.r[i] / 255;
        colors[i * 3 + 1] = rgb.g[i] / 255;
        colors[i * 3 + 2] = rgb.b[i] / 255;
      }
      return;
    }
    const color = new this.three.Color();
    if (this.colorView === 'intensity' && intensity && this.intensityRange) {
      const [lo, hi] = this.intensityRange;
      const extent = Math.max(1e-6, hi - lo);
      for (let i = 0; i < n; i++) {
        const t = Math.max(0, Math.min(1, (intensity[i] - lo) / extent));
        // Blue (low) → red (high), matching the full-load scalar ramp.
        color.setHSL((1 - t) * 0.66, 1, 0.5);
        colors[i * 3] = color.r;
        colors[i * 3 + 1] = color.g;
        colors[i * 3 + 2] = color.b;
      }
      return;
    }
    const axis = this.options.colorAxis === 'y' ? 1 : 2;
    const bounds = this.recenteredBounds();
    const extent = Math.max(1e-6, bounds.max[axis] - bounds.min[axis]);
    for (let i = 0; i < n; i++) {
      const t = Math.max(
        0,
        Math.min(1, (positions[i * 3 + axis] - bounds.min[axis]) / extent)
      );
      // Blue (low) → red (high), the same ramp the full-load height view uses.
      color.setHSL((1 - t) * 0.66, 1, 0.5);
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
  }

  private evict(): void {
    const budget = this.options.pointBudget ?? DEFAULT_POINT_BUDGET;
    const cap = budget * (this.options.cacheFactor ?? DEFAULT_CACHE_FACTOR);
    let total = 0;
    for (const entry of this.loaded.values()) {
      total += entry.pointCount;
    }
    if (total <= cap) {
      return;
    }
    // Oldest-first among currently hidden nodes.
    const candidates = [...this.loaded.entries()]
      .filter(([, entry]) => !entry.points.visible)
      .sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    let evicted = false;
    for (const [id, entry] of candidates) {
      if (total <= cap) {
        break;
      }
      entry.points.geometry.dispose();
      this.group.remove(entry.points);
      this.loaded.delete(id);
      total -= entry.pointCount;
      evicted = true;
    }
    if (evicted) this.pickVersionCounter++;
  }
}
