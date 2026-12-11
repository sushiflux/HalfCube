// Measures how wide a nearly vertical line is in a screenshot of the 3D view, in CSS pixels (used by viewport-display.spec.ts for the
// outline of curved faces). The width is the line's ink: along a horizontal scan, how far each pixel has moved from what would be there
// without the line towards the line's own colour, added up. A line of width w drawn with anti-aliasing adds up to w whatever its
// sub-pixel place. The amounts are read in linear light, which is what a coverage fraction means in the image (the view blends there):
// a 1.5 px edge reads 1.5, where the encoded values would read 1.3.
import { pixelAt, type Rgb } from "./png.ts";
import type { HostShot } from "./viewport.ts";

/** How far each side of the expected place the scan reaches, CSS px. */
const REACH = 6;

const toLinear = (v: number): number => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

const linearAt = (shot: HostShot, x: number, y: number): [number, number, number] => {
  const p = pixelAt(shot.image, x, y);
  return [toLinear(p[0]), toLinear(p[1]), toLinear(p[2])];
};

export interface InkOptions {
  /**
   * The same view drawn without the line (same size, same place): what would be there is then read from it. Without it the colours
   * beside the line are interpolated across the scan, which fits a flat background but not a face that shades towards the line.
   */
  without?: HostShot;
}

/**
 * The ink width of the line through `at` (a client point on it) with the given screen direction, measured on the pixel row of `at`.
 * `line` is the line's colour. Returns CSS px across the line.
 */
export function inkWidthAt(shot: HostShot, at: { x: number; y: number }, direction: { x: number; y: number }, line: Rgb, options: InkOptions = {}): number {
  const lineColour = [toLinear(line[0]), toLinear(line[1]), toLinear(line[2])];
  const p = shot.at(at);
  const y = Math.round(p.y);
  const reach = REACH * shot.scale;
  const x0 = Math.round(p.x - reach), x1 = Math.round(p.x + reach);
  const patch = (x: number): number[] => {
    const a = linearAt(shot, x, y), b = linearAt(shot, x + (x < p.x ? 1 : -1), y);
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  };
  const left = patch(x0), right = patch(x1);
  let ink = 0;
  for (let x = x0; x <= x1; x++) {
    const t = (x - x0) / (x1 - x0);
    const px = linearAt(shot, x, y);
    const without = options.without ? linearAt(options.without, x, y) : null;
    let along = 0, norm = 0;
    for (let c = 0; c < 3; c++) {
      const base = without ? without[c]! : left[c]! + (right[c]! - left[c]!) * t;
      const d = lineColour[c]! - base;
      along += (px[c]! - base) * d;
      norm += d * d;
    }
    if (norm < 0.006) continue; // the line colour is too close to what is beside it to read an amount
    ink += Math.min(1, Math.max(0, along / norm));
  }
  // The scan crosses a slanted line at a long angle: the width across it is the scanned width times the sine of that angle.
  const across = Math.abs(direction.y) / Math.hypot(direction.x, direction.y);
  return (ink / shot.scale) * across;
}
