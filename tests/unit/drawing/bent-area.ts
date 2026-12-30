// How much cut face a picture shows on one side of a place, counted in strips across it, whatever order the borders come in. Test help only.
import { pointsAlong } from "../../../app/src/drawing/clip.ts";
import type { FlatArea } from "../../../app/src/drawing/curves.ts";

/** Exact for straight borders; round ones are taken as short straight pieces. `from`, `to`: only what lies between them. */
export function surfaceOf(areas: readonly FlatArea[], axis: "x" | "y" = "x", from = -Infinity, to = Infinity): number {
  const other = axis === "x" ? "y" : "x";
  let total = 0;
  for (const { border } of areas) {
    const pieces = border.flatMap((c) => {
      const p = pointsAlong(c, 1e-3);
      return p.slice(1).map((q, i) => [p[i]![axis], p[i]![other], q[axis], q[other]] as const);
    });
    const places = pieces.flatMap(([a, , b]) => [a, b]), low = Math.max(from, Math.min(...places)), high = Math.min(to, Math.max(...places));
    const corners = [...new Set([low, high, ...places.filter((n) => n > low && n < high)])].sort((a, b) => a - b);
    for (let i = 1; i < corners.length; i++) {
      const wide = corners[i]! - corners[i - 1]!, at = corners[i - 1]! + wide / 2;
      if (wide < 1e-9) continue;
      const hits = pieces.filter(([a, , b]) => a > at !== b > at).map(([a, p, b, q]) => p + ((q - p) * (at - a)) / (b - a)).sort((p, q) => p - q);
      for (let k = 1; k < hits.length; k += 2) total += (hits[k]! - hits[k - 1]!) * wide;
    }
  }
  return total;
}
