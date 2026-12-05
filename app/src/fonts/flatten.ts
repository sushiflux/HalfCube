// An outline of a text (TextContour.path) as a line of points, for the rubber band of the text tool: straight segments as they are, curves cut
// into `steps` pieces. It is only for showing a preview while the dialog is open; the drawn text of the sketch has its own tessellation.
import { SEGMENT_NUMBERS } from "./outline.ts";

/** The points of one closed outline in the text frame, in path order (the closing line back to the first point is not repeated). */
export function flattenContour(path: readonly number[], steps = 8): [number, number][] {
  const out: [number, number][] = [];
  let x = path[1] ?? 0;
  let y = path[2] ?? 0;
  out.push([x, y]);
  for (let i = 3; i < path.length; ) {
    const code = path[i]!;
    if (code === 1) {
      x = path[i + 1]!;
      y = path[i + 2]!;
      out.push([x, y]);
    } else if (code === 2) {
      const [cx, cy, ex, ey] = [path[i + 1]!, path[i + 2]!, path[i + 3]!, path[i + 4]!];
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const u = 1 - t;
        out.push([u * u * x + 2 * u * t * cx + t * t * ex, u * u * y + 2 * u * t * cy + t * t * ey]);
      }
      x = ex;
      y = ey;
    } else if (code === 3) {
      const [ax, ay, bx, by, ex, ey] = [path[i + 1]!, path[i + 2]!, path[i + 3]!, path[i + 4]!, path[i + 5]!, path[i + 6]!];
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const u = 1 - t;
        out.push([u * u * u * x + 3 * u * u * t * ax + 3 * u * t * t * bx + t * t * t * ex, u * u * u * y + 3 * u * u * t * ay + 3 * u * t * t * by + t * t * t * ey]);
      }
      x = ex;
      y = ey;
    } else {
      break;
    }
    i += (SEGMENT_NUMBERS[code] ?? path.length) + 1;
  }
  return out;
}
