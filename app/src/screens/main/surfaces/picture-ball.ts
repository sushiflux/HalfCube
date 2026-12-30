// The user's own picture on a ball, for its tile: drawn in software from the decoded pixels (picture-balls.ts keeps it). The light comes from the upper left, as on the balls of
// the shipped surfaces.
import type { SurfacePixels } from "../../../materials/surface-pixels.ts";

export function pictureBall({ width, height, rgba }: SurfacePixels, px: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(px * px * 4), r = px / 2 - 1, light = [-0.45, 0.6, 0.66] as const;
  // The picture covers the ball once, its shorter side whole.
  const side = Math.min(width, height);
  for (let y = 0; y < px; y++)
    for (let x = 0; x < px; x++) {
      const nx = (x + 0.5 - px / 2) / r, ny = (px / 2 - y - 0.5) / r, d = Math.hypot(nx, ny);
      if (d > 1 + 1 / r) continue;
      const nz = Math.sqrt(Math.max(0, 1 - d * d));
      const u = 0.5 + Math.asin(Math.max(-1, Math.min(1, nx))) / Math.PI, v = 0.5 - Math.asin(Math.max(-1, Math.min(1, ny))) / Math.PI;
      const sx = Math.min(width - 1, Math.max(0, Math.floor((width - side) / 2 + u * side))), sy = Math.min(height - 1, Math.max(0, Math.floor((height - side) / 2 + v * side)));
      const from = (sy * width + sx) * 4, to = (y * px + x) * 4;
      const lit = 0.42 + 0.68 * Math.max(0, nx * light[0] + ny * light[1] + nz * light[2]);
      for (let c = 0; c < 3; c++) out[to + c] = rgba[from + c]! * lit;
      out[to + 3] = 255 * Math.min(1, Math.max(0, (1 - d) * r + 1));
    }
  return out;
}
