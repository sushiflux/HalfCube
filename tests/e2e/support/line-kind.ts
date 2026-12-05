// Tells a solid line from a dashed one and from none in a screenshot of the 3D view (used by viewport-display.spec.ts and see-through.spec.ts).
import { colourDistance, pixelAt } from "./png.ts";
import type { HostShot } from "./viewport.ts";

export interface LineInk {
  /** Share of the samples along the line where a line is drawn. */
  inked: number;
  /** Number of separate drawn stretches (a dashed line has many, a solid one one). */
  runs: number;
}

/**
 * Samples a straight screen line from a to b (client points) between 15 % and 85 % of its length. A sample is ink when the pixel
 * (or one within a pixel across the line) differs from what lies 5 CSS px to both sides of it: the faces or the background.
 */
export function inkAlong(shot: HostShot, a: { x: number; y: number }, b: { x: number; y: number }): LineInk {
  const pa = shot.at(a), pb = shot.at(b);
  const len = Math.hypot(pb.x - pa.x, pb.y - pa.y);
  const nx = -(pb.y - pa.y) / len, ny = (pb.x - pa.x) / len;
  const side = 5 * shot.scale;
  let inked = 0, samples = 0, runs = 0, inRun = false;
  for (let s = len * 0.15; s <= len * 0.85; s += 1) {
    const x = pa.x + ((pb.x - pa.x) * s) / len, y = pa.y + ((pb.y - pa.y) * s) / len;
    const left = pixelAt(shot.image, x + nx * side, y + ny * side), right = pixelAt(shot.image, x - nx * side, y - ny * side);
    let ink = false;
    for (let o = -1; o <= 1 && !ink; o++) {
      const p = pixelAt(shot.image, x + nx * o, y + ny * o);
      ink = colourDistance(p, left) > 25 && colourDistance(p, right) > 25;
    }
    samples++;
    if (ink) inked++;
    if (ink && !inRun) runs++;
    inRun = ink;
  }
  return { inked: inked / Math.max(1, samples), runs };
}

/** What a sampled line looks like: not drawn, dashed (many stretches, partly inked) or solid. */
export function lineKind(ink: LineInk): "none" | "dashed" | "solid" | "unclear" {
  if (ink.inked < 0.1) return "none";
  if (ink.inked > 0.9 && ink.runs <= 2) return "solid";
  if (ink.inked > 0.2 && ink.inked < 0.85 && ink.runs >= 6) return "dashed";
  return "unclear";
}
