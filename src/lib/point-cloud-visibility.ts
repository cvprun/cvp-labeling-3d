// Pure helpers for per-point visibility in the point cloud editor. A mask of
// 1 (visible) / 0 (hidden) is derived from the per-point class labels plus the
// user's display rules, then uploaded as a vertex attribute so the shader can
// discard hidden points. Selection and picking honor the same mask, which is
// what enables the CloudCompare-style "paint → hide → keep painting" loop.

/** Global label-based display rule for the cloud. */
export type SegVisibilityMode = 'all' | 'hide-labeled' | 'labeled-only';

export const SEG_VISIBILITY_MODES: SegVisibilityMode[] = [
  'all',
  'hide-labeled',
  'labeled-only',
];

/**
 * Compute the visibility mask for `labels` (0 = unlabeled, n = class value n).
 * `hiddenValues` holds label values whose class is individually hidden.
 * Writes into `out` when its length matches, else allocates.
 */
export function computeVisibilityMask(
  labels: Uint16Array,
  mode: SegVisibilityMode,
  hiddenValues: ReadonlySet<number>,
  out?: Uint8Array
): Uint8Array {
  const mask =
    out && out.length === labels.length ? out : new Uint8Array(labels.length);
  const noHidden = hiddenValues.size === 0;
  if (mode === 'all' && noHidden) {
    mask.fill(1);
    return mask;
  }
  for (let i = 0; i < labels.length; i++) {
    const v = labels[i];
    let visible = true;
    if (mode === 'hide-labeled' && v > 0) {
      visible = false;
    } else if (mode === 'labeled-only' && v === 0) {
      visible = false;
    } else if (v > 0 && !noHidden && hiddenValues.has(v)) {
      visible = false;
    }
    mask[i] = visible ? 1 : 0;
  }
  return mask;
}

/** True when every point is visible under the given rules (fast-path check). */
export function isEverythingVisible(
  mode: SegVisibilityMode,
  hiddenValues: ReadonlySet<number>
): boolean {
  return mode === 'all' && hiddenValues.size === 0;
}
