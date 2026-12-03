// Footprint statistics for cuboid placement in the point cloud editor.
// Framework-free (flat arrays in, numbers out) so the heavy geometry math
// stays testable outside three.js.
//
// The histogram-based ground-height estimator that used to live here was
// retired when the ground was redefined as the reference-grid plane (the
// grid-height display setting, auto = cloud bottom face).

export interface FootprintStats {
  /** Points whose horizontal position falls inside the footprint. */
  count: number;
  /** Up-axis range of those points (undefined when count is 0). */
  minUp?: number;
  maxUp?: number;
}

/**
 * Collect the up-axis range of points inside a horizontal footprint rectangle.
 * For Y-up the footprint spans X×Z; for Z-up it spans X×Y. Bounds are
 * inclusive and may be given in any order.
 */
export function footprintStats(
  positions: Float32Array,
  upAxis: 'y' | 'z',
  a0: number,
  a1: number,
  b0: number,
  b1: number
): FootprintStats {
  const count = Math.floor(positions.length / 3);
  const minA = Math.min(a0, a1);
  const maxA = Math.max(a0, a1);
  const minB = Math.min(b0, b1);
  const maxB = Math.max(b0, b1);
  const upOff = upAxis === 'z' ? 2 : 1;
  const bOff = upAxis === 'z' ? 1 : 2; // second horizontal axis (Y for Z-up, Z for Y-up)
  let n = 0;
  let minUp = Infinity;
  let maxUp = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3];
    if (x < minA || x > maxA) continue;
    const b = positions[i * 3 + bOff];
    if (b < minB || b > maxB) continue;
    const up = positions[i * 3 + upOff];
    if (up < minUp) minUp = up;
    if (up > maxUp) maxUp = up;
    n++;
  }
  return n === 0 ? {count: 0} : {count: n, minUp, maxUp};
}
