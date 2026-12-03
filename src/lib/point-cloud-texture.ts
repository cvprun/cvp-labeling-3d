// Per-point colors sampled from a texture image via PLY texture coordinates.
// Framework-free (flat arrays in, flat colors out) so the sampling math stays
// testable without a DOM canvas; the editor supplies decoded RGBA pixels.

/** Decoded RGBA pixels, the shape ImageData/getImageData provides. */
export interface TexturePixels {
  data: Uint8ClampedArray | ArrayLike<number>;
  width: number;
  height: number;
}

/**
 * Sample a texture at each point's (u, v) into flat RGB floats (0..1).
 * Nearest-neighbor with clamped coordinates; V follows the PLY/OpenGL
 * convention (origin bottom-left), so it flips against the image's top-left
 * pixel rows. Points with non-finite UVs fall back to mid-gray.
 */
export function sampleTextureColors(
  uv: Float32Array,
  image: TexturePixels
): Float32Array {
  const count = Math.floor(uv.length / 2);
  const colors = new Float32Array(count * 3);
  const {data, width, height} = image;
  const maxX = width - 1;
  const maxY = height - 1;
  for (let i = 0; i < count; i++) {
    const u = uv[i * 2];
    const v = uv[i * 2 + 1];
    if (!Number.isFinite(u) || !Number.isFinite(v)) {
      colors[i * 3] = 0.5;
      colors[i * 3 + 1] = 0.5;
      colors[i * 3 + 2] = 0.5;
      continue;
    }
    const x = Math.min(maxX, Math.max(0, Math.round(u * maxX)));
    const y = Math.min(maxY, Math.max(0, Math.round((1 - v) * maxY)));
    const o = (y * width + x) * 4;
    colors[i * 3] = data[o] / 255;
    colors[i * 3 + 1] = data[o + 1] / 255;
    colors[i * 3 + 2] = data[o + 2] / 255;
  }
  return colors;
}
