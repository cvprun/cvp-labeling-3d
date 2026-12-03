// Scalar → RGB colormaps for point cloud scalar fields (height, intensity).
// Framework-free so the 3D canvas and future chart/export code share them.

export type ColormapName = 'turbo' | 'viridis';

/**
 * Google's Turbo colormap, polynomial approximation (Mikhailov, 2019).
 * Input t is clamped to [0, 1]; returns normalized [r, g, b] floats.
 */
export function turbo(t: number): [number, number, number] {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  const r =
    0.13572138 +
    x *
      (4.6153926 +
        x *
          (-42.66032258 + x * (132.13108234 + x * (-152.94239396 + x * 59.28637943))));
  const g =
    0.09140261 +
    x *
      (2.19418839 +
        x * (4.84296658 + x * (-14.18503333 + x * (4.27729857 + x * 2.82956604))));
  const b =
    0.1066733 +
    x *
      (12.64194608 +
        x * (-60.58204836 + x * (110.36276771 + x * (-89.90310912 + x * 27.34824973))));
  const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
  return [clamp(r), clamp(g), clamp(b)];
}

// Nine evenly spaced viridis stops (matplotlib reference values).
const VIRIDIS_STOPS: Array<[number, number, number]> = [
  [0.267004, 0.004874, 0.329415],
  [0.281412, 0.155834, 0.469201],
  [0.244972, 0.287675, 0.53726],
  [0.190631, 0.407061, 0.556089],
  [0.147607, 0.511733, 0.557049],
  [0.119699, 0.61849, 0.536347],
  [0.20803, 0.718701, 0.472873],
  [0.430983, 0.808473, 0.346476],
  [0.993248, 0.906157, 0.143936],
];

/** Matplotlib viridis via linear interpolation over nine stops. */
export function viridis(t: number): [number, number, number] {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  const pos = x * (VIRIDIS_STOPS.length - 1);
  const i = Math.min(VIRIDIS_STOPS.length - 2, Math.floor(pos));
  const f = pos - i;
  const a = VIRIDIS_STOPS[i];
  const b = VIRIDIS_STOPS[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

/** Map a normalized scalar (0..1) through the named colormap. */
export function scalarToRgb(
  t: number,
  map: ColormapName = 'turbo'
): [number, number, number] {
  return map === 'viridis' ? viridis(t) : turbo(t);
}
