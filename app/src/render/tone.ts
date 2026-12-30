// From light to what a screen shows: the curve every picture goes through, and sRGB.
import type { Rgb } from "../viewport/types.ts";

/** Linear light as "#rrggbb"; what is brighter than white is white. */
export function cssOf(color: Rgb): string {
  const part = (v: number): string => {
    const c = Math.min(1, Math.max(0, v));
    const s = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
    return Math.round(s * 255).toString(16).padStart(2, "0");
  };
  return `#${color.map(part).join("")}`;
}

/** The curve every picture goes through (Khronos "PBR Neutral"), so the background of the view has the colour it has in the picture. */
export function toned(color: Rgb): Rgb {
  const start = 0.8 - 0.04;
  const low = Math.min(...color);
  const less = low < 0.08 ? low - 6.25 * low * low : 0.04;
  const c: Rgb = [color[0] - less, color[1] - less, color[2] - less];
  const peak = Math.max(...c);
  if (peak < start) return c;
  const d = 1 - start;
  const pressed = 1 - (d * d) / (peak + d - start);
  const white = 1 - 1 / (0.15 * (peak - pressed) + 1);
  const part = (v: number): number => (v * pressed * (1 - white)) / peak + pressed * white;
  return [part(c[0]), part(c[1]), part(c[2])];
}
