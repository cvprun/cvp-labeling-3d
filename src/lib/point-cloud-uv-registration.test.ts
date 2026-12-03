import {describe, expect, it} from 'vitest';

import {
  MIN_CORRESPONDENCES,
  projectToUv,
  reprojectionError,
  solveCameraMatrix,
} from '@/lib/point-cloud-uv-registration';

const WIDTH = 640;
const HEIGHT = 480;

// Synthetic pinhole camera: K[R|t] with R = I, t = 0, focal 500, principal
// point at the image center. Points must sit at Z > 0 (in front).
const FX = 500;
const FY = 500;
const CX = 320;
const CY = 240;

function project(x: number, y: number, z: number): [number, number] {
  return [(FX * x) / z + CX, (FY * y) / z + CY];
}

// Non-coplanar world points: a cube spanning two depth planes.
const CUBE: number[][] = [
  [-1, -1, 5],
  [1, -1, 5],
  [1, 1, 5],
  [-1, 1, 5],
  [-1, -1, 7],
  [1, -1, 7],
  [1, 1, 7],
  [-1, 1, 7],
];
const CUBE_IMAGE = CUBE.map(([x, y, z]) => project(x, y, z));

describe('solveCameraMatrix', () => {
  it('recovers a camera that reprojects with negligible error', () => {
    const P = solveCameraMatrix(CUBE, CUBE_IMAGE);
    expect(P).not.toBeNull();
    expect(reprojectionError(CUBE, CUBE_IMAGE, P!)).toBeLessThan(1e-4);
  });

  it('rejects fewer than the minimum correspondences', () => {
    expect(solveCameraMatrix(CUBE.slice(0, 5), CUBE_IMAGE.slice(0, 5))).toBeNull();
    expect(MIN_CORRESPONDENCES).toBe(6);
  });

  it('rejects mismatched counts', () => {
    expect(solveCameraMatrix(CUBE, CUBE_IMAGE.slice(0, 7))).toBeNull();
  });

  it('degrades gracefully under pixel noise (error near the noise level)', () => {
    // Deterministic sub-pixel jitter on the image points.
    const jitter = (i: number) => (Math.sin(i * 43.11) * 0.5) as number;
    const noisy = CUBE_IMAGE.map(([px, py], i) => [
      px + jitter(i),
      py + jitter(i + 99),
    ]);
    const P = solveCameraMatrix(CUBE, noisy);
    expect(P).not.toBeNull();
    // Normalized DLT should stay within a couple pixels of the noisy targets.
    expect(reprojectionError(CUBE, noisy, P!)).toBeLessThan(2);
  });
});

describe('projectToUv', () => {
  it('maps points to bottom-left-origin UVs consistent with the pixels', () => {
    const P = solveCameraMatrix(CUBE, CUBE_IMAGE)!;
    const positions = new Float32Array(CUBE.flat());
    const uv = projectToUv(positions, P, WIDTH, HEIGHT);
    for (let i = 0; i < CUBE.length; i++) {
      const [px, py] = CUBE_IMAGE[i];
      expect(uv[i * 2]).toBeCloseTo(px / WIDTH, 4);
      expect(uv[i * 2 + 1]).toBeCloseTo(1 - py / HEIGHT, 4);
    }
  });

  it('flags points behind the camera as NaN', () => {
    const P = solveCameraMatrix(CUBE, CUBE_IMAGE)!;
    // A point behind the camera (negative Z for this rig).
    const positions = new Float32Array([0, 0, -5]);
    const uv = projectToUv(positions, P, WIDTH, HEIGHT);
    expect(Number.isNaN(uv[0])).toBe(true);
    expect(Number.isNaN(uv[1])).toBe(true);
  });
});
