// Tells a solid line from a dashed one and from a dash-dot one in a screenshot of the sketch view (the centre line is drawn dash-dot).
import { colourDistance, pixelAt } from "./png.ts";
import type { HostShot } from "./viewport.ts";

export interface Runs {
  /** Lengths in CSS pixels of the drawn stretches between the two ends of the sample (the first and the last one, cut by the sample, are dropped). */
  ink: number[];
  /** Lengths in CSS pixels of the gaps between them. */
  gap: number[];
  /** Share of the samples that are ink. */
  inked: number;
}

/**
 * Samples the straight line from a to b (page points; nearly horizontal or vertical) from 5 % to 95 % of its length and returns the lengths of
 * its stretches and gaps. A sample is ink when the pixel (or one within a pixel across the line) differs from what lies 5 CSS px to both sides.
 */
export function runsAlong(shot: HostShot, a: { x: number; y: number }, b: { x: number; y: number }): Runs {
  const pa = shot.at(a), pb = shot.at(b);
  const len = Math.hypot(pb.x - pa.x, pb.y - pa.y);
  const nx = -(pb.y - pa.y) / len, ny = (pb.x - pa.x) / len;
  const side = 5 * shot.scale;
  const flags: boolean[] = [];
  for (let s = len * 0.05; s <= len * 0.95; s += 1) {
    const x = pa.x + ((pb.x - pa.x) * s) / len, y = pa.y + ((pb.y - pa.y) * s) / len;
    const left = pixelAt(shot.image, x + nx * side, y + ny * side), right = pixelAt(shot.image, x - nx * side, y - ny * side);
    let ink = false;
    for (let o = -1; o <= 1 && !ink; o++) {
      const p = pixelAt(shot.image, x + nx * o, y + ny * o);
      ink = colourDistance(p, left) > 25 && colourDistance(p, right) > 25;
    }
    flags.push(ink);
  }
  // One sample that reads as a gap between two inked ones is a pixel of the anti-aliased edge that came out close to the background (a dash is
  // never that short: the shortest gap of any pattern is several samples), so it does not break the stretch.
  for (let i = 1; i < flags.length - 1; i++) if (!flags[i] && flags[i - 1] && flags[i + 1]) flags[i] = true;
  const stretches: { ink: boolean; length: number }[] = [];
  for (const f of flags) {
    const last = stretches.at(-1);
    if (last && last.ink === f) last.length += 1;
    else stretches.push({ ink: f, length: 1 });
  }
  const inner = stretches.slice(1, -1);
  return {
    ink: inner.filter((s) => s.ink).map((s) => s.length / shot.scale),
    gap: inner.filter((s) => !s.ink).map((s) => s.length / shot.scale),
    inked: flags.filter(Boolean).length / Math.max(1, flags.length),
  };
}

export type Pattern = "none" | "solid" | "dashed" | "dashdot" | "unclear";

/** none: nothing drawn; solid: one stretch; dashed: several stretches of one length; dashdot: several stretches of two lengths (long and short). */
export function patternOf(runs: Runs): Pattern {
  if (runs.inked < 0.05) return "none";
  if (runs.inked > 0.9 && runs.ink.length <= 1) return "solid";
  if (runs.ink.length < 3) return "unclear";
  const min = Math.min(...runs.ink), max = Math.max(...runs.ink);
  return max >= 2.2 * min ? "dashdot" : "dashed";
}
