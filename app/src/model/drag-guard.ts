// The one guard of a drag step: a line the user pulls by one end never becomes shorter than a minimum length.
//
// Why: dragging an end point with the mouse onto the other end of the same line (the pointer lands exactly on it, or a pixel from it) asked
// the engine for a line of a few hundredths of a micrometre. The solver accepts that (its own threshold is 1e-6 mm), but such a line is no line
// any more: nothing can be measured, constrained or extruded with it. Instead of refusing the drag (a refusal opens a message for what the
// user did with one mouse movement), the end point stops at the minimum distance, on the side the pointer came from, and the line keeps
// its direction. Nothing is shown, the end point simply does not go closer; moving the pointer away carries it along again.
//
// Only the drag of ONE point is guarded: a group of dragged points (a whole line, an arc, a spline) keeps its shape and its lengths.
import type { DragTarget } from "../engine/generated/protocol.ts";
import type { SketchData } from "../document/types.ts";

/**
 * The shortest line a drag leaves (mm). 0.01 mm is 10 micrometres: far below anything drawn by hand (one pixel of the most zoomed-in view is
 * about 0.001 mm), far above the solver's threshold of 1e-6 mm, so a line that is still short is clearly distinguishable from none.
 */
export const MIN_DRAGGED_LENGTH_MM = 0.01;

/**
 * The targets of a drag step with the minimum length kept. `sketch` is the sketch as the last step solved it: the other ends of the lines of
 * the dragged point are read from there. A line that is already shorter than the minimum is not made longer: it keeps the length it has.
 * Returns the same array when nothing had to change.
 */
export function keepMinimumLength(sketch: SketchData, targets: readonly DragTarget[], minimum: number = MIN_DRAGGED_LENGTH_MM): readonly DragTarget[] {
  if (targets.length !== 1) return targets;
  const target = targets[0]!;
  const at = new Map(sketch.points.map((p) => [p.id, p]));
  const own = at.get(target.id);
  if (!own) return targets;
  let x = target.x;
  let y = target.y;
  // A point can end several lines (the corner of a rectangle, the joint of a polyline): the target keeps its distance from the other end of each.
  // Pushing away from one end can bring it closer to another, so the lines are looked at twice, which settles every real case.
  for (let pass = 0; pass < 2; pass += 1) {
    for (const line of sketch.lines) {
      const otherId = line.p1 === target.id ? line.p2 : line.p2 === target.id ? line.p1 : null;
      if (otherId === null || otherId === target.id) continue;
      const other = at.get(otherId);
      if (!other) continue;
      const floor = Math.min(minimum, Math.hypot(own.x - other.x, own.y - other.y));
      let dx = x - other.x;
      let dy = y - other.y;
      let d = Math.hypot(dx, dy);
      if (d >= floor) continue;
      // Straight onto the other end: the line keeps the direction it had.
      if (d < 1e-12) {
        dx = own.x - other.x;
        dy = own.y - other.y;
        d = Math.hypot(dx, dy);
      }
      if (d < 1e-12) {
        dx = 1;
        dy = 0;
        d = 1;
      }
      x = other.x + (dx / d) * floor;
      y = other.y + (dy / d) * floor;
    }
  }
  return x === target.x && y === target.y ? targets : [{ ...target, x, y }];
}
