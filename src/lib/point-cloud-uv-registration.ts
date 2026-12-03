// Recover per-point texture coordinates for a point cloud from 2D↔3D
// correspondences: the user pairs pixels in a texture photo with points in the
// cloud, and DLT (Direct Linear Transform) solves the 3×4 camera matrix that
// projects the cloud into the photo. Every point is then projected to a UV.
// Framework-free (flat arrays in/out) so the linear algebra stays testable
// off three.js. Intrinsics are unknown — DLT absorbs them into P — so a photo
// shot from any angle works, given ≥6 non-coplanar correspondences.

/** Minimum correspondences for a full projective camera (11 DOF / 2 per pair). */
export const MIN_CORRESPONDENCES = 6;

/**
 * Distinct, evenly-spread hue for the Nth correspondence — shared by the panel
 * pixel dots, the list rows, and the 3D markers so a pair reads as one color.
 */
export function correspondenceColor(index: number): string {
  return `hsl(${(index * 137.508) % 360}, 85%, 55%)`;
}

/** A 3×4 camera matrix stored row-major as 12 numbers. */
export type CameraMatrix = number[];

// ---- Jacobi eigen decomposition (symmetric matrices) -------------------------

/**
 * Eigenvector for the smallest eigenvalue of a symmetric n×n matrix (row-major),
 * via the cyclic Jacobi rotation method. Used to find the null space of AᵀA.
 */
function smallestEigenvector(m: number[], n: number): number[] {
  // Working copy of the matrix and identity accumulator for eigenvectors.
  const a = m.slice();
  const v = new Array(n * n).fill(0);
  for (let i = 0; i < n; i++) v[i * n + i] = 1;
  const at = (i: number, j: number) => a[i * n + j];
  for (let sweep = 0; sweep < 100; sweep++) {
    // Largest off-diagonal magnitude — convergence when negligible.
    let off = 0;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) off += at(i, j) * at(i, j);
    }
    if (off < 1e-20) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = at(p, q);
        if (Math.abs(apq) < 1e-18) continue;
        const app = at(p, p);
        const aqq = at(q, q);
        const phi = 0.5 * Math.atan2(2 * apq, aqq - app);
        const c = Math.cos(phi);
        const s = Math.sin(phi);
        // Rotate rows/columns p,q of A.
        for (let k = 0; k < n; k++) {
          const akp = a[k * n + p];
          const akq = a[k * n + q];
          a[k * n + p] = c * akp - s * akq;
          a[k * n + q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p * n + k];
          const aqk = a[q * n + k];
          a[p * n + k] = c * apk - s * aqk;
          a[q * n + k] = s * apk + c * aqk;
        }
        // Accumulate the rotation into the eigenvector matrix.
        for (let k = 0; k < n; k++) {
          const vkp = v[k * n + p];
          const vkq = v[k * n + q];
          v[k * n + p] = c * vkp - s * vkq;
          v[k * n + q] = s * vkp + c * vkq;
        }
      }
    }
  }
  // Smallest diagonal (eigenvalue) → its eigenvector column.
  let best = 0;
  for (let i = 1; i < n; i++) {
    if (a[i * n + i] < a[best * n + best]) best = i;
  }
  const out = new Array(n);
  for (let k = 0; k < n; k++) out[k] = v[k * n + best];
  return out;
}

// ---- Small dense matrix helpers ----------------------------------------------

/** Invert a 3×3 matrix (row-major). Returns null when singular. */
function invert3x3(m: number[]): number[] | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-15) return null;
  const inv = 1 / det;
  return [
    A * inv,
    (c * h - b * i) * inv,
    (b * f - c * e) * inv,
    B * inv,
    (a * i - c * g) * inv,
    (c * d - a * f) * inv,
    C * inv,
    (b * g - a * h) * inv,
    (a * e - b * d) * inv,
  ];
}

/** 3×3 (row-major) × 3×4 (row-major) → 3×4 (row-major). */
function mul3x3by3x4(a: number[], b: number[]): number[] {
  const out = new Array(12).fill(0);
  for (let r = 0; r < 3; r++) {
    for (let col = 0; col < 4; col++) {
      let sum = 0;
      for (let k = 0; k < 3; k++) sum += a[r * 3 + k] * b[k * 4 + col];
      out[r * 4 + col] = sum;
    }
  }
  return out;
}

/** 3×4 (row-major) × 4×4 (row-major) → 3×4 (row-major). */
function mul3x4by4x4(a: number[], b: number[]): number[] {
  const out = new Array(12).fill(0);
  for (let r = 0; r < 3; r++) {
    for (let col = 0; col < 4; col++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[r * 4 + k] * b[k * 4 + col];
      out[r * 4 + col] = sum;
    }
  }
  return out;
}

// ---- DLT camera solve --------------------------------------------------------

interface ImageNorm {
  matrix: number[]; // 3×3 similarity T (row-major)
  points: number[][]; // normalized [u, v]
}

/** Hartley isotropic normalization of 2D points: centroid→0, mean dist→√2. */
function normalizeImage(points: number[][]): ImageNorm | null {
  const n = points.length;
  let cu = 0;
  let cv = 0;
  for (const p of points) {
    cu += p[0];
    cv += p[1];
  }
  cu /= n;
  cv /= n;
  let dist = 0;
  for (const p of points) dist += Math.hypot(p[0] - cu, p[1] - cv);
  dist /= n;
  if (!(dist > 1e-12)) return null;
  const s = Math.SQRT2 / dist;
  return {
    matrix: [s, 0, -s * cu, 0, s, -s * cv, 0, 0, 1],
    points: points.map(p => [s * (p[0] - cu), s * (p[1] - cv)]),
  };
}

interface WorldNorm {
  matrix: number[]; // 4×4 similarity U (row-major)
  points: number[][]; // normalized [x, y, z]
}

/** Isotropic normalization of 3D points: centroid→0, mean dist→√3. */
function normalizeWorld(points: number[][]): WorldNorm | null {
  const n = points.length;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const p of points) {
    cx += p[0];
    cy += p[1];
    cz += p[2];
  }
  cx /= n;
  cy /= n;
  cz /= n;
  let dist = 0;
  for (const p of points) dist += Math.hypot(p[0] - cx, p[1] - cy, p[2] - cz);
  dist /= n;
  if (!(dist > 1e-12)) return null;
  const s = Math.sqrt(3) / dist;
  return {
    matrix: [s, 0, 0, -s * cx, 0, s, 0, -s * cy, 0, 0, s, -s * cz, 0, 0, 0, 1],
    points: points.map(p => [s * (p[0] - cx), s * (p[1] - cy), s * (p[2] - cz)]),
  };
}

/**
 * Solve the 3×4 camera matrix mapping world points to image pixels from ≥6
 * correspondences via normalized DLT. `world` are [x,y,z]; `image` are pixel
 * [u,v] (top-left origin, +y down). Returns the matrix (row-major, 12 numbers,
 * sign-fixed so input points have positive depth) or null when there are too
 * few points or the configuration is degenerate (e.g. all coplanar).
 */
export function solveCameraMatrix(
  world: number[][],
  image: number[][]
): CameraMatrix | null {
  if (world.length < MIN_CORRESPONDENCES || world.length !== image.length) {
    return null;
  }
  const wn = normalizeWorld(world);
  const inr = normalizeImage(image);
  if (!wn || !inr) return null;

  // Build A (2n×12) so that A·p = 0 with p the flattened camera matrix.
  const n = world.length;
  const A: number[] = [];
  for (let i = 0; i < n; i++) {
    const [X, Y, Z] = wn.points[i];
    const [u, v] = inr.points[i];
    // Row for u: [-X -Y -Z -1, 0 0 0 0, uX uY uZ u]
    A.push(-X, -Y, -Z, -1, 0, 0, 0, 0, u * X, u * Y, u * Z, u);
    // Row for v: [0 0 0 0, -X -Y -Z -1, vX vY vZ v]
    A.push(0, 0, 0, 0, -X, -Y, -Z, -1, v * X, v * Y, v * Z, v);
  }
  // Normal matrix AᵀA (12×12), then its smallest eigenvector = null space.
  const rows = 2 * n;
  const ata = new Array(144).fill(0);
  for (let i = 0; i < 12; i++) {
    for (let j = i; j < 12; j++) {
      let sum = 0;
      for (let r = 0; r < rows; r++) sum += A[r * 12 + i] * A[r * 12 + j];
      ata[i * 12 + j] = sum;
      ata[j * 12 + i] = sum;
    }
  }
  const p = smallestEigenvector(ata, 12);
  // Denormalize: P = T⁻¹ · P̂ · U.
  const tInv = invert3x3(inr.matrix);
  if (!tInv) return null;
  const P = mul3x3by3x4(tInv, mul3x4by4x4(p, wn.matrix));
  if (P.some(x => !Number.isFinite(x))) return null;

  // Sign fix: make input points project with positive depth (w > 0) so the
  // behind-camera test in projectToUv is meaningful.
  let meanW = 0;
  for (let i = 0; i < n; i++) {
    const [X, Y, Z] = world[i];
    meanW += P[8] * X + P[9] * Y + P[10] * Z + P[11];
  }
  if (meanW < 0) {
    for (let k = 0; k < 12; k++) P[k] = -P[k];
  }
  return P;
}

/**
 * Project every point through the camera matrix into a UV coordinate. UVs use
 * a bottom-left origin (matching sampleTextureColors): u = px/width,
 * v = 1 − py/height. Points at or behind the camera get NaN UVs (rendered as
 * the gray fallback). `positions` is flat XYZ (length count*3).
 */
export function projectToUv(
  positions: Float32Array,
  camera: CameraMatrix,
  width: number,
  height: number
): Float32Array {
  const count = Math.floor(positions.length / 3);
  const uv = new Float32Array(count * 2);
  const [p0, p1, p2, p3, p4, p5, p6, p7, p8, p9, p10, p11] = camera;
  for (let i = 0; i < count; i++) {
    const X = positions[i * 3];
    const Y = positions[i * 3 + 1];
    const Z = positions[i * 3 + 2];
    const w = p8 * X + p9 * Y + p10 * Z + p11;
    if (w <= 1e-9) {
      uv[i * 2] = NaN;
      uv[i * 2 + 1] = NaN;
      continue;
    }
    const px = (p0 * X + p1 * Y + p2 * Z + p3) / w;
    const py = (p4 * X + p5 * Y + p6 * Z + p7) / w;
    uv[i * 2] = px / width;
    uv[i * 2 + 1] = 1 - py / height;
  }
  return uv;
}

/**
 * RMS reprojection error (pixels) of the correspondences under `camera` — the
 * quality signal shown to the user. Infinity when a point lands behind the
 * camera (a broken solve).
 */
export function reprojectionError(
  world: number[][],
  image: number[][],
  camera: CameraMatrix
): number {
  const [p0, p1, p2, p3, p4, p5, p6, p7, p8, p9, p10, p11] = camera;
  let sum = 0;
  for (let i = 0; i < world.length; i++) {
    const [X, Y, Z] = world[i];
    const w = p8 * X + p9 * Y + p10 * Z + p11;
    if (Math.abs(w) < 1e-12) return Infinity;
    const px = (p0 * X + p1 * Y + p2 * Z + p3) / w;
    const py = (p4 * X + p5 * Y + p6 * Z + p7) / w;
    sum += (px - image[i][0]) ** 2 + (py - image[i][1]) ** 2;
  }
  return Math.sqrt(sum / world.length);
}
