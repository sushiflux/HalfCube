// Outlines of straight lines in a flat picture, the last corner joined with the first: whether one crosses or touches itself, and whether two lines meet. The engine asks the
// same with the same steps (engine/src/drawing/outline.cpp), so both say the same of every outline. Pure functions.
import type { DrawingViewPoint } from "./types.ts";

/** An outline has to enclose more than this, in square mm of the model. */
const LEAST_AREA = 1e-6;

/** On which side of the line from a to b the point c lies: above 0 to the left, below 0 to the right, 0 on it. */
const sideOf = (a: DrawingViewPoint, b: DrawingViewPoint, c: DrawingViewPoint): number => (b.u - a.u) * (c.v - a.v) - (b.v - a.v) * (c.u - a.u);

/** Whether c, which lies on the line through a and b, lies between them. */
const between = (a: DrawingViewPoint, b: DrawingViewPoint, c: DrawingViewPoint): boolean =>
  Math.min(a.u, b.u) <= c.u && c.u <= Math.max(a.u, b.u) && Math.min(a.v, b.v) <= c.v && c.v <= Math.max(a.v, b.v);

/** Whether the line from a to b and the one from c to d have a point in common, an end included. */
export function linesMeet(a: DrawingViewPoint, b: DrawingViewPoint, c: DrawingViewPoint, d: DrawingViewPoint): boolean {
  const c1 = sideOf(a, b, c), d1 = sideOf(a, b, d), a2 = sideOf(c, d, a), b2 = sideOf(c, d, b);
  if (((c1 > 0 && d1 < 0) || (c1 < 0 && d1 > 0)) && ((a2 > 0 && b2 < 0) || (a2 < 0 && b2 > 0))) return true;
  return (c1 === 0 && between(a, b, c)) || (d1 === 0 && between(a, b, d)) || (a2 === 0 && between(c, d, a)) || (b2 === 0 && between(c, d, b));
}

/** What is wrong with an outline of at least three corners, or null. flat: it encloses nothing. */
export function outlineIssue(points: readonly DrawingViewPoint[]): "crosses" | "flat" | null {
  const n = points.length;
  const at = (i: number): DrawingViewPoint => points[i % n]!;
  for (let i = 0; i < n; i++)
    for (let k = i + 2; k < n; k++) if ((k + 1) % n !== i && linesMeet(at(i), at(i + 1), at(k), at(k + 1))) return "crosses";
  let twice = 0;
  for (let i = 1; i + 1 < n; i++) twice += sideOf(at(0), at(i), at(i + 1));
  if (!(Math.abs(twice) > 2 * LEAST_AREA)) return "flat";
  for (let i = 0; i < n; i++) {
    const a = at(i), b = at(i + 1), c = at(i + 2);
    // Two lines after each other share a corner; more they share when the second one runs back along the first.
    if (sideOf(a, b, c) === 0 && (b.u - a.u) * (c.u - b.u) + (b.v - a.v) * (c.v - b.v) <= 0) return "crosses";
  }
  return null;
}
